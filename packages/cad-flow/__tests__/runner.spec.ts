import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { AcDbDatabase } from '@mlightcad/data-model'
import { convertToModelMessages, jsonSchema, tool, type UIMessage } from 'ai'

import { CONVENTIONS } from '../src/core/conventions'
import { buildExcelSheets, type FlowExcelLayout } from '../src/core/excelLayout'
import { createExcelExportLatch } from '../src/core/excelOnce'
import { encodeExport } from '../src/core/exporter'
import type { FlowResult } from '../src/core/runner'
import { runExtraction } from '../src/core/runner'
import { jsonToolModelOutput } from '../src/core/toolOutput'

const fixture = readFileSync(join(__dirname, 'sheet-set.dxf'), 'utf8')

async function database(): Promise<AcDbDatabase> {
  const db = new AcDbDatabase()
  await db.read(fixture, { readOnly: true })
  return db
}

describe('cad-flow extraction engine', () => {
  test('reads title blocks from a DXF fixture', async () => {
    const db = await database()
    const result = runExtraction(
      'title-block',
      { database: db, fileName: 'sheet-set.dxf' },
      CONVENTIONS
    )
    expect(result.tables).toHaveLength(1)
    expect(result.tables[0]!.columns.length).toBeGreaterThan(3)
    expect(result.tables[0]!.rows.length).toBeGreaterThan(0)
    expect(result.checks.some(check => check.level === 'pass')).toBe(true)
  })

  test('exports a result table to xlsx, json and markdown', async () => {
    const db = await database()
    const result = runExtraction(
      'dimensions',
      { database: db, fileName: 'sheet-set.dxf' },
      CONVENTIONS
    )
    const table = result.tables[0]!
    for (const format of ['xlsx', 'json', 'md'] as const) {
      const exported = encodeExport(table, format, 'sheet-set')
      expect(exported.bytes.length).toBeGreaterThan(0)
      expect(exported.fileName).toBe(`sheet-set.${format}`)
    }
  })
})

describe('cad-flow Excel export latch', () => {
  const output = {
    fileName: 'sheet-set.xlsx',
    mediaType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    byteLength: 128
  }

  test('downloads only once even if the tool is called repeatedly', () => {
    let downloads = 0
    const once = createExcelExportLatch(() => {
      downloads++
      return output
    })
    expect(once()).toEqual({ output, duplicate: false })
    expect(once()).toEqual({ output, duplicate: true })
    expect(once()).toEqual({ output, duplicate: true })
    expect(downloads).toBe(1)
  })

  test('allows a retry after a failed download', () => {
    let downloads = 0
    const once = createExcelExportLatch(() => {
      downloads++
      if (downloads === 1) throw new Error('write failed')
      return output
    })
    expect(() => once()).toThrow('write failed')
    expect(once()).toEqual({ output, duplicate: false })
    expect(downloads).toBe(2)
  })

  test('passes the requested layout to the first download only', () => {
    const seen: FlowExcelLayout[] = []
    const once = createExcelExportLatch((layout: FlowExcelLayout) => {
      seen.push(layout)
      return { ...output, layout }
    })
    expect(once('attribute-value').output.layout).toBe('attribute-value')
    expect(once('table').duplicate).toBe(true)
    expect(seen).toEqual(['attribute-value'])
  })
})

describe('cad-flow Excel layouts', () => {
  const result = (columns: string[], rows: (string | number)[][]): FlowResult =>
    ({
      task: 'title-block',
      convention: CONVENTIONS[0]!,
      checks: [],
      tables: [
        {
          title: 'Title blocks',
          columns,
          rows,
          sourceIds: rows.map(() => []),
          json: {}
        }
      ]
    }) as FlowResult

  test('default table layout keeps the header and every row', () => {
    const sheets = buildExcelSheets(
      result(
        ['Frame', '图号', 'Missing'],
        [
          ['A1', 'X-1', ''],
          ['A2', 'X-2', '比例']
        ]
      )
    )
    expect(sheets).toEqual([
      {
        name: 'Title blocks',
        rows: [
          ['Frame', '图号', 'Missing'],
          ['A1', 'X-1', ''],
          ['A2', 'X-2', '比例']
        ]
      }
    ])
  })

  test('attribute-value transposes a single row into two columns', () => {
    const sheets = buildExcelSheets(
      result(['Frame', '图号', 'Missing'], [['A1', 'X-1', '比例']]),
      'attribute-value',
      { attribute: '属性', value: '值' }
    )
    expect(sheets[0]!.rows).toEqual([
      ['属性', '值'],
      ['Frame', 'A1'],
      ['图号', 'X-1'],
      ['Missing', '比例']
    ])
    expect(sheets[0]!.name).toBe('Title blocks')
  })

  test('attribute-value gives a clear hint for a multi-row result', () => {
    expect(() =>
      buildExcelSheets(
        result(
          ['Frame', '图号'],
          [
            ['A1', 'X-1'],
            ['A2', 'X-2'],
            ['A3', 'X-3']
          ]
        ),
        'attribute-value'
      )
    ).toThrow(/"Title blocks" has 3 rows[\s\S]*default table layout/)
    // The default layout still exports all rows.
    expect(
      buildExcelSheets(result(['Frame'], [['A1'], ['A2']]))[0]?.rows
    ).toHaveLength(3)
  })
})

describe('cad-flow tool output normalization', () => {
  const containsUndefined = (value: unknown): boolean => {
    if (value === undefined) return true
    if (Array.isArray(value)) return value.some(containsUndefined)
    if (value && typeof value === 'object') {
      return Object.values(value).some(containsUndefined)
    }
    return false
  }

  test('drops nested undefined so tool history converts to ModelMessage[]', () => {
    const tools = {
      flow_run_extraction: tool({
        description: 'test tool',
        inputSchema: jsonSchema<{ task: string }>({ type: 'object' }),
        execute: async () => ({}),
        toModelOutput: jsonToolModelOutput
      })
    }
    const messages = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'run the task' }]
      },
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          {
            type: 'tool-flow_run_extraction',
            toolCallId: 'call-1',
            state: 'output-available',
            input: { task: 'title-block' },
            // What the raw tool returned before normalization: instruction is
            // undefined and a fact contains undefined too.
            output: {
              ok: true,
              instruction: undefined,
              facts: { drawingNumber: 'A-1', revision: undefined }
            }
          }
        ]
      },
      {
        id: 'user-2',
        role: 'user',
        parts: [{ type: 'text', text: 'export to excel' }]
      }
    ] as unknown as UIMessage[]

    const modelMessages = convertToModelMessages(messages, {
      tools,
      ignoreIncompleteToolCalls: true
    })
    const toolMessage = modelMessages.find(message => message.role === 'tool')
    const output = toolMessage?.content[0]?.output
    // Only the tool-result value is subject to the JSON value validation that
    // standardized the prompt; optional fields such as providerExecuted may
    // legitimately be undefined on tool-call parts.
    expect(output).toEqual({
      type: 'json',
      value: { ok: true, facts: { drawingNumber: 'A-1' } }
    })
    expect(containsUndefined(output)).toBe(false)
  })
})
