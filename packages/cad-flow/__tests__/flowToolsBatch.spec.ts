import {
  FLOW_EXTRACTION_TOOL,
  FLOW_EXPORT_TOOL,
  FLOW_RESTORE_TOOL,
  createFlowTools
} from '../src/agent/flowTools'
import type { FlowAgentRuntime } from '../src/agent/flowAgentRuntime'
import { flowExportDrawing, flowRestoreDrawing } from '../src/core/specialTasks'
import { runExtraction } from '../src/core/runner'

jest.mock('@mlightcad/cad-agent-core', () => ({
  createCadToolCatalog: jest.fn(() => [])
}))

jest.mock('../src/core/conventionStore.js', () => ({
  loadConventionPacks: jest.fn(() => [{ id: 'generic', name: 'Generic' }])
}))

jest.mock('../src/agent/flowAgentRuntime.js', () => ({
  createFlowSession: jest.fn(() => ({})),
  ensureFlowGenerationSession: jest.fn(async () => ({}))
}))

jest.mock('../src/core/specialTasks.js', () => ({
  flowPrepareDatabase: jest.fn(async (attached: { key: string }) => ({
    key: attached.key
  })),
  flowExportDrawing: jest.fn(
    async (format: string, attached: { file: File }) => ({
      fileName: `${attached.file.name}.${format}`,
      mediaType: 'application/octet-stream',
      byteLength: 16
    })
  ),
  flowExportExcel: jest.fn(() => ({
    fileName: 'result.xlsx',
    mediaType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    byteLength: 32
  })),
  flowRestoreDrawing: jest.fn(async (attached: { file: File }) => ({
    fileName: `${attached.file.name}.dxf`,
    dxfLength: 128,
    entityCount: 3,
    report: 'ok'
  }))
}))

jest.mock('../src/core/runner.js', () => ({
  runExtraction: jest.fn((task: string, drawing: { fileName: string }) => ({
    task,
    convention: drawing.fileName.includes('mech')
      ? { id: 'mechanical-gb', name: 'Mechanical GB' }
      : { id: 'generic', name: 'Generic' },
    tables: [
      {
        title: 'Table',
        columns: ['A'],
        rows: [['value']],
        sourceIds: [[]],
        json: { fileName: drawing.fileName }
      }
    ],
    checks: [{ level: 'pass', message: `checked ${drawing.fileName}` }]
  }))
}))

function attachedFile(name: string, isImage: boolean) {
  return {
    key: `file-${name}`,
    file: { name } as File,
    bytes: new ArrayBuffer(0),
    isImage
  }
}

function runtime(files: ReturnType<typeof attachedFile>[]): FlowAgentRuntime {
  return {
    getAttached: () => files[0] ?? null,
    getAttachedFiles: () => files,
    getParams: () => ({}),
    getPrompt: () => '',
    getLocale: () => 'en',
    getDatabase: async () => null,
    getViewerContainer: () => null,
    setResult: jest.fn(),
    getResult: () => null,
    onNarrative: () => undefined,
    reportGeneration: jest.fn()
  } as unknown as FlowAgentRuntime
}

function execute(tool: unknown, input: Record<string, unknown>) {
  const entry = tool as {
    execute: (input: unknown, options: unknown) => Promise<unknown>
  }
  return entry.execute(input, { abortSignal: new AbortController().signal })
}

beforeEach(() => jest.clearAllMocks())

describe('cad-flow batch tool orchestration', () => {
  test('extraction runs on every CAD attachment and merges the results', async () => {
    const host = runtime([
      attachedFile('plate-a.dwg', false),
      attachedFile('notes.png', true),
      attachedFile('plate-b.dxf', false)
    ])
    const tools = createFlowTools(host)

    const output = (await execute(tools[FLOW_EXTRACTION_TOOL], {
      task: 'bom'
    })) as {
      ok: boolean
      tables: Array<{ title: string }>
      facts: Array<{ table: string; data: unknown }>
    }

    expect(output.ok).toBe(true)
    expect(runExtraction).toHaveBeenCalledTimes(2)
    expect(output.tables.map(table => table.title)).toEqual([
      'plate-a.dwg · Table',
      'plate-b.dxf · Table'
    ])
    expect(output.facts).toHaveLength(2)
    expect(host.setResult).toHaveBeenCalledWith(
      expect.objectContaining({
        checks: [
          { level: 'pass', message: 'Processed 2 drawings' },
          { level: 'pass', message: 'plate-a.dwg: checked plate-a.dwg' },
          { level: 'pass', message: 'plate-b.dxf: checked plate-b.dxf' }
        ]
      })
    )
  })

  test('reports every convention when a batch mixes packs', async () => {
    const host = runtime([
      attachedFile('mech-a.dwg', false),
      attachedFile('generic-b.dwg', false)
    ])
    const tools = createFlowTools(host)

    const output = (await execute(tools[FLOW_EXTRACTION_TOOL], {
      task: 'bom'
    })) as {
      conventions?: Array<{ id: string; name: string }>
    }

    expect(output.conventions).toEqual([
      { id: 'mechanical-gb', name: 'Mechanical GB' },
      { id: 'generic', name: 'Generic' }
    ])
  })

  test('conversion exports every CAD attachment in one call', async () => {
    const host = runtime([
      attachedFile('a.dwg', false),
      attachedFile('b.dxf', false),
      attachedFile('preview.png', true)
    ])
    const tools = createFlowTools(host)

    const output = (await execute(tools[FLOW_EXPORT_TOOL], {
      format: 'pdf'
    })) as {
      ok: boolean
      files: Array<{ fileName: string }>
    }

    expect(output.ok).toBe(true)
    expect(flowExportDrawing).toHaveBeenCalledTimes(2)
    expect(output.files.map(file => file.fileName)).toEqual([
      'a.dwg.pdf',
      'b.dxf.pdf'
    ])
  })

  test('restoration downloads one DXF per image attachment', async () => {
    const host = runtime([
      attachedFile('a.png', true),
      attachedFile('b.dwg', false),
      attachedFile('c.jpg', true)
    ])
    const tools = createFlowTools(host)

    const output = (await execute(tools[FLOW_RESTORE_TOOL], {})) as {
      ok: boolean
      files: Array<{ fileName: string }>
    }

    expect(output.ok).toBe(true)
    expect(flowRestoreDrawing).toHaveBeenCalledTimes(2)
    expect(output.files.map(file => file.fileName)).toEqual([
      'a.png.dxf',
      'c.jpg.dxf'
    ])
  })

  test('tools report a clear error when no attachment of the required kind exists', async () => {
    const host = runtime([attachedFile('only-image.png', true)])
    const tools = createFlowTools(host)

    const output = (await execute(tools[FLOW_EXTRACTION_TOOL], {
      task: 'bom'
    })) as { ok: boolean; error: string }

    expect(output).toEqual({
      ok: false,
      error: 'Attach at least one DWG / DXF drawing first.'
    })
  })
})
