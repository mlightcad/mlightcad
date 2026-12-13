import {
  acapSetRedrawReferenceImages,
  appendImageRedrawHint,
  buildCadAgentSystemPrompt,
  CadSessionOpenMode,
  createDatabaseSession
} from '@mlightcad/cad-agent-core'
import { Experimental_Agent as Agent } from 'ai'
import { AcDbDatabase } from '@mlightcad/data-model'

import type { FlowGenerationState } from '../src/core/generation'
import { restoreDrawingFromImage } from '../src/core/imageRestore'

/**
 * The "model" is simulated by a fake Agent whose generate() runs one
 * execute_cad_script call through the real cad-agent-core tool catalog. That
 * keeps the drawing, reference-image wiring, progress and DXF export paths
 * real while avoiding network calls.
 */
const DRAW_SCRIPT = `
const spec = {
  profile: 'general', units: 'mm',
  calibration: [{ id: 'cal', method: 'similarity',
    sourcePoints: [[0,0],[100,0],[0,100]],
    cadPoints: [[0,0],[100,0],[0,100]], evidence: 'known' }],
  entities: [
    { id: 'l1', type: 'line', start: [0, 0], end: [100, 0] },
    { id: 't1', type: 'text', position: [10, 10], text: 'PLATE' },
    { id: 'd1', type: 'linear_dimension', p1: [0, 0], p2: [100, 0],
      dimLine: [50, -10], value: 100 }
  ]
};
cad.redraw.validate(spec);
const drawResult = cad.redraw.draw(spec);
cad.redraw.compare(spec, { calibration: 'cal' });
return { drawResult };
`

/** Draws in two rounds so entityAppended progress is observable. */
const TWO_STEP_SCRIPT = `
const base = { profile: 'visual-trace', units: 'unitless' };
const a = cad.redraw.draw({ ...base, entities: [
  { id: 'a1', type: 'line', start: [0, 0], end: [10, 0] }
] });
const b = cad.redraw.draw({ ...base, entities: [
  { id: 'b1', type: 'circle', center: [5, 5], radius: 2 },
  { id: 'b2', type: 'line', start: [0, 10], end: [10, 10] }
] });
return { a, b };
`

const EMPTY_SCRIPT = 'return { ok: true }'

jest.mock('ai', () => ({
  ...(jest.requireActual('ai') as object),
  Experimental_Agent: jest.fn()
}))

jest.mock('@mlightcad/cad-llm-plugin', () => ({
  acapLlmCreateModel: jest.fn(() => ({})),
  acapLlmLoadConfig: jest.fn(async () => ({})),
  acapLlmResolveActiveSettings: jest.fn(() => ({ apiKey: 'test-key' })),
  acapLlmSkipDataUrlDownload: undefined
}))

// The headless session lives in cad-script-core; avoid pulling the whole
// viewer graph (and its browser-only dependencies) into a Node test. The
// prompt / hint modules are the real shared ones from cad-agent-core.
jest.mock('@mlightcad/cad-agent-core', () => {
  const core = jest.requireActual('@mlightcad/cad-script-core')
  const hints = jest.requireActual(
    '../../cad-agent-core/src/prompt/imageRedrawHint.ts'
  )
  const prompts = jest.requireActual(
    '../../cad-agent-core/src/prompt/cadAgentSystemPrompt.ts'
  )
  return {
    CadSessionOpenMode: core.CadSessionOpenMode,
    createDatabaseSession: core.createDatabaseSession,
    createCadToolCatalog: core.createCadToolCatalog,
    acapSetRedrawReferenceImages: jest.fn(),
    appendImageRedrawHint: jest.fn(hints.appendImageRedrawHint),
    buildCadAgentSystemPrompt: jest.fn(prompts.buildCadAgentSystemPrompt)
  }
})

/** Minimal browser API stand-ins for the Node test environment. */
class FileReaderStub {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  result = 'data:image/png;base64,AAAA'
  readAsDataURL(): void {
    this.onload?.()
  }
}

type GenerateOptions = {
  prompt: Array<{ role: string; content: unknown[] }>
  abortSignal?: AbortSignal
}

let script = DRAW_SCRIPT
let generateOptions: GenerateOptions | null = null
let generateError: Error | null = null
let onGenerate: (() => void) | null = null

beforeAll(() => {
  ;(globalThis as unknown as { FileReader: unknown }).FileReader =
    FileReaderStub
})

beforeEach(() => {
  jest.clearAllMocks()
  script = DRAW_SCRIPT
  generateOptions = null
  generateError = null
  onGenerate = null
  ;(Agent as unknown as jest.Mock).mockImplementation(
    ({
      tools
    }: {
      tools: Record<string, { execute: (input: unknown) => Promise<unknown> }>
    }) => ({
      generate: async (options: GenerateOptions) => {
        generateOptions = options
        onGenerate?.()
        if (generateError) throw generateError
        // A real agent stops calling tools once its signal is aborted.
        if (options.abortSignal?.aborted) {
          const error = new Error('Aborted')
          error.name = 'AbortError'
          throw error
        }
        await tools.execute_cad_script.execute({ code: script })
        return {
          text: 'Redraw status: pass; compare verdict aligned',
          steps: [{ toolCalls: [{ toolName: 'execute_cad_script' }] }]
        }
      }
    })
  )
})

function attached(): { file: File; bytes: ArrayBuffer } {
  return {
    file: { name: 'plate.png', type: 'image/png' } as File,
    bytes: new ArrayBuffer(4)
  }
}

function writeSession(database = new AcDbDatabase()) {
  return createDatabaseSession(database, {
    title: 'plate',
    openMode: CadSessionOpenMode.Write
  })
}

describe('cad-flow image restore (cad.redraw agent)', () => {
  test('runs the shared agent prompt with a real dimension entity', async () => {
    const database = new AcDbDatabase()
    const states: FlowGenerationState[] = []
    const { file, bytes } = attached()

    const result = await restoreDrawingFromImage(file, bytes, {
      session: writeSession(database),
      onProgress: state => states.push(state)
    })

    expect(Agent).toHaveBeenCalledTimes(1)
    expect(buildCadAgentSystemPrompt).toHaveBeenCalledWith('simple', {
      newDrawing: false
    })
    expect(appendImageRedrawHint).toHaveBeenCalledWith(expect.any(Array), {
      batch: true,
      framePreference: 'include'
    })
    // Interactive FRAME GATE question is replaced by the batch hint.
    const parts = generateOptions?.prompt[0]?.content ?? []
    expect(JSON.stringify(parts)).toContain('do NOT ask questions')
    expect(JSON.stringify(parts)).toContain('data:image/png;base64,AAAA')
    // Reference image registration makes cad.redraw.compare work.
    const provider = (acapSetRedrawReferenceImages as jest.Mock).mock
      .calls[0][0] as () => readonly string[]
    expect(provider()).toEqual(['data:image/png;base64,AAAA'])
    expect(acapSetRedrawReferenceImages).toHaveBeenLastCalledWith(undefined)

    expect(result.entityCount).toBeGreaterThan(0)
    expect(result.report).toContain('Redraw agent')
    expect(result.dxf).toContain('SECTION')
    expect(result.dxf).toMatch(/^DIMENSION$/m)
    expect(
      [...database.tables.blockTable.modelSpace.newIterator()].length
    ).toBe(result.entityCount)
    expect(states[0]?.phase).toBe('vision')
    expect(states.some(state => state.phase === 'drawing')).toBe(true)
    expect(states[states.length - 1]).toMatchObject({
      phase: 'done',
      entityCount: result.entityCount
    })
  })

  test('falls back to a writable headless session', async () => {
    const { file, bytes } = attached()
    const result = await restoreDrawingFromImage(file, bytes)
    expect(result.entityCount).toBeGreaterThan(0)
    expect(result.report).toContain('Redraw agent')
  })

  test('resolves the session at call time instead of using a stale one', async () => {
    const database = new AcDbDatabase()
    const live = writeSession(database)
    const { file, bytes } = attached()
    const result = await restoreDrawingFromImage(file, bytes, {
      session: createDatabaseSession(new AcDbDatabase(), {
        openMode: CadSessionOpenMode.Read
      }),
      resolveSession: async () => live
    })
    expect(result.entityCount).toBeGreaterThan(0)
    expect(
      [...database.tables.blockTable.modelSpace.newIterator()].length
    ).toBe(result.entityCount)
  })

  test('reports progressive drawing steps as entity events arrive', async () => {
    script = TWO_STEP_SCRIPT
    const states: FlowGenerationState[] = []
    const { file, bytes } = attached()
    const result = await restoreDrawingFromImage(file, bytes, {
      session: writeSession(),
      onProgress: state => states.push(state)
    })
    const drawing = states.filter(state => state.phase === 'drawing')
    expect(drawing.length).toBeGreaterThan(1)
    expect(drawing[drawing.length - 1]?.entityCount).toBe(result.entityCount)
    expect(states[states.length - 1]).toMatchObject({
      phase: 'done',
      entityCount: result.entityCount
    })
  })

  test('fails clearly when the agent drew nothing', async () => {
    script = EMPTY_SCRIPT
    const { file, bytes } = attached()
    await expect(restoreDrawingFromImage(file, bytes)).rejects.toThrow(
      /No entities were created/
    )
    expect(acapSetRedrawReferenceImages).toHaveBeenLastCalledWith(undefined)
  })

  test('clears the reference image provider even when the agent fails', async () => {
    generateError = new Error('model unavailable')
    const { file, bytes } = attached()
    await expect(restoreDrawingFromImage(file, bytes)).rejects.toThrow(
      'model unavailable'
    )
    expect(acapSetRedrawReferenceImages).toHaveBeenLastCalledWith(undefined)
  })

  test('forwards the abort signal to the agent loop', async () => {
    const controller = new AbortController()
    const { file, bytes } = attached()
    await restoreDrawingFromImage(file, bytes, {
      abortSignal: controller.signal
    })
    expect(generateOptions?.abortSignal).toBe(controller.signal)
  })

  test('does not start an agent when already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const states: FlowGenerationState[] = []
    const { file, bytes } = attached()
    await expect(
      restoreDrawingFromImage(file, bytes, {
        abortSignal: controller.signal,
        onProgress: state => states.push(state)
      })
    ).rejects.toThrow('Aborted')
    expect(Agent).not.toHaveBeenCalled()
    expect(states).toEqual([])
  })

  test('stops before exporting when aborted during the agent run', async () => {
    const controller = new AbortController()
    onGenerate = () => controller.abort()
    const states: FlowGenerationState[] = []
    const { file, bytes } = attached()
    await expect(
      restoreDrawingFromImage(file, bytes, {
        abortSignal: controller.signal,
        onProgress: state => states.push(state)
      })
    ).rejects.toThrow('Aborted')
    expect(states).toEqual([{ phase: 'vision', entityCount: 0 }])
  })

  // Regression: a restored drawing used to fail with "read_only" whenever the
  // live viewer document was missing or opened in read-only mode.
  test.each([
    [
      'read-only resolver',
      async () =>
        createDatabaseSession(new AcDbDatabase(), {
          openMode: CadSessionOpenMode.Read
        })
    ],
    [
      'throwing resolver',
      async (): Promise<ReturnType<typeof createDatabaseSession>> => {
        throw new Error('viewer unavailable')
      }
    ]
  ])(
    'repairs a %s with a headless writable session',
    async (_label, resolve) => {
      const { file, bytes } = attached()
      const result = await restoreDrawingFromImage(file, bytes, {
        resolveSession: resolve
      })
      expect(result.entityCount).toBeGreaterThan(0)
      expect(result.dxf).toContain('SECTION')
      expect(result.report).toContain('Redraw agent')
    }
  )
})
