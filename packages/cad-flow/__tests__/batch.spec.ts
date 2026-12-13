import { mergeFlowResults } from '../src/core/batch'
import { GENERIC, MECHANICAL_GB } from '../src/core/conventions'
import type { FlowResult } from '../src/core/runner'
import type { ConventionPack } from '../src/core/conventions'

function result(
  task: string,
  count: number,
  convention: ConventionPack = GENERIC
): FlowResult {
  return {
    task,
    convention,
    tables: [
      {
        title: 'Title blocks',
        columns: ['Frame', 'Number'],
        rows: Array.from({ length: count }, (_row, i) => [
          `frame-${i}`,
          `A-${i}`
        ]),
        sourceIds: [],
        json: { count }
      }
    ],
    checks: [{ level: 'pass', message: `Detected ${count} frame(s)` }]
  }
}

describe('cad-flow multi-drawing batch merge', () => {
  test('throws on an empty batch', () => {
    expect(() => mergeFlowResults([])).toThrow('No drawings were processed')
  })

  test('merges tables and checks of several drawings with file labels', () => {
    const merged = mergeFlowResults([
      { fileName: 'plate-a.dwg', result: result('title-block', 1) },
      { fileName: 'plate-b.dxf', result: result('title-block', 2) }
    ])

    expect(merged.task).toBe('title-block')
    expect(merged.tables).toHaveLength(2)
    expect(merged.tables[0]!.title).toBe('plate-a.dwg · Title blocks')
    expect(merged.tables[1]!.title).toBe('plate-b.dxf · Title blocks')
    expect(merged.tables[0]!.rows).toHaveLength(1)
    expect(merged.tables[1]!.rows).toHaveLength(2)
    expect(merged.checks[0]).toEqual({
      level: 'pass',
      message: 'Processed 2 drawings'
    })
    expect(merged.checks[1]).toEqual({
      level: 'pass',
      message: 'plate-a.dwg: Detected 1 frame(s)'
    })
    expect(merged.checks[2]).toEqual({
      level: 'pass',
      message: 'plate-b.dxf: Detected 2 frame(s)'
    })
  })

  test('uses singular wording for a single drawing', () => {
    const merged = mergeFlowResults([
      { fileName: 'only.dxf', result: result('bom', 3) }
    ])
    expect(merged.checks[0]!.message).toBe('Processed 1 drawing')
    expect(merged.tables[0]!.title).toBe('only.dxf · Title blocks')
  })

  test('disambiguates attachments that share a file name', () => {
    const merged = mergeFlowResults([
      { fileName: 'plate.dwg', result: result('title-block', 1) },
      { fileName: 'plate.dwg', result: result('title-block', 2) }
    ])
    expect(merged.tables.map(table => table.title)).toEqual([
      'plate.dwg · Title blocks',
      'plate.dwg (2) · Title blocks'
    ])
    expect(merged.checks[2]!.message).toBe('plate.dwg (2): Detected 2 frame(s)')
  })

  test('keeps all distinct conventions when a batch mixes packs', () => {
    const merged = mergeFlowResults([
      { fileName: 'a.dwg', result: result('bom', 1, MECHANICAL_GB) },
      { fileName: 'b.dwg', result: result('bom', 1, GENERIC) },
      { fileName: 'c.dwg', result: result('bom', 1, MECHANICAL_GB) }
    ])
    expect(merged.convention).toBe(MECHANICAL_GB)
    expect(merged.conventions).toEqual([MECHANICAL_GB, GENERIC])
  })

  test('omits the conventions array when every file uses one pack', () => {
    const merged = mergeFlowResults([
      { fileName: 'a.dwg', result: result('bom', 1) },
      { fileName: 'b.dwg', result: result('bom', 1) }
    ])
    expect(merged.conventions).toBeUndefined()
  })

  test('keeps every table so Excel gets one sheet per file', () => {
    const merged = mergeFlowResults(
      ['a.dwg', 'b.dwg', 'c.dwg'].map(fileName => ({
        fileName,
        result: result('dimensions', 4)
      }))
    )
    const titles = merged.tables.map(table => table.title)
    expect(new Set(titles).size).toBe(3)
  })
})
