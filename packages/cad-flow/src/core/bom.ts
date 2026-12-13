/**
 * Reads BOM / schedule tables drawn as text in a grid (the usual form in
 * DWG/DXF: lines plus TEXT, not an ACAD_TABLE).
 *
 * A header row is a line of texts that match at least three of the pack's
 * column names. Columns are the header texts' left edges; item rows are the
 * text bands next to the header, walked away from it in the pack's direction
 * (GB mechanical: upwards) until the row pitch breaks.
 */

import type { ConventionPack, FieldSpec } from './conventions.js'
import { normalizeLabel, type TextItem } from './entities.js'

export interface BomCell {
  value: string
  sourceIds: string[]
}

export interface BomTable {
  id: string
  /** Column keys in left-to-right order, with the header text found for each. */
  columns: Array<{ key: string; label: string; header: string; x: number }>
  rows: Array<{ cells: Record<string, BomCell>; y: number }>
  direction: 'up' | 'down'
  headerIds: string[]
  /** Every text id that belongs to the table, header included. */
  textIds: string[]
  /** Insertion point of the first header text, for frame assignment. */
  anchor: { x: number; y: number }
  missingColumns: string[]
}

interface Band {
  y: number
  items: TextItem[]
}

/** Groups texts into horizontal bands by insertion-point height. */
function bands(items: readonly TextItem[]): Band[] {
  const sorted = [...items].sort((a, b) => a.at.y - b.at.y)
  const result: Band[] = []
  for (const item of sorted) {
    const last = result[result.length - 1]
    if (last && Math.abs(item.at.y - last.y) <= item.height * 0.6) {
      last.items.push(item)
      last.y = last.items.reduce((s, i) => s + i.at.y, 0) / last.items.length
    } else {
      result.push({ y: item.at.y, items: [item] })
    }
  }
  return result
}

function columnOf(label: string, columns: readonly FieldSpec[]): FieldSpec | undefined {
  const key = normalizeLabel(label)
  return columns.find((c) => c.aliases.some((a) => normalizeLabel(a) === key))
}

export function findBoms(texts: readonly TextItem[], convention: ConventionPack): BomTable[] {
  const specs = convention.bom.columns
  const required = specs.filter((s) => s.required)
  const tables: BomTable[] = []
  const used = new Set<string>()

  for (const band of bands(texts.filter((t) => !t.tag))) {
    // One header text per column; the leftmost wins when a name repeats.
    const header = new Map<string, { spec: FieldSpec; item: TextItem }>()
    for (const item of [...band.items].sort((a, b) => a.at.x - b.at.x)) {
      const spec = columnOf(item.text, specs)
      if (spec && !header.has(spec.key)) header.set(spec.key, { spec, item })
    }
    const requiredFound = required.filter((r) => header.has(r.key)).length
    if (header.size < 3 || requiredFound < Math.min(2, required.length)) continue
    if ([...header.values()].some(({ item }) => used.has(item.id))) continue

    const columns = [...header.values()]
      .sort((a, b) => a.item.at.x - b.item.at.x)
      .map(({ spec, item }) => ({ key: spec.key, label: spec.label, header: item.text, x: item.at.x }))
    const h = Math.max(...[...header.values()].map((c) => c.item.height))
    const headerIds = [...header.values()].map((c) => c.item.id)
    const left = columns[0]!.x - 2 * h
    const lastHeader = [...header.values()].find((c) => c.spec.key === columns[columns.length - 1]!.key)!.item
    const right = Math.max(lastHeader.box?.maxX ?? lastHeader.at.x, lastHeader.at.x) + 12 * h

    const inRange = texts.filter(
      (t) => !t.tag && !headerIds.includes(t.id) && !used.has(t.id) && t.at.x >= left && t.at.x <= right
    )
    const candidates = bands(inRange)

    const walk = (direction: 'up' | 'down'): Band[] => {
      const side = candidates
        .filter((b) => (direction === 'up' ? b.y > band.y + h * 0.6 : b.y < band.y - h * 0.6))
        .sort((a, b) => Math.abs(a.y - band.y) - Math.abs(b.y - band.y))
      const rows: Band[] = []
      let previous = band.y
      let pitch: number | undefined
      for (const candidate of side) {
        const gap = Math.abs(candidate.y - previous)
        const limit = pitch === undefined ? 4 * h : Math.max(1.6 * pitch, 2 * h)
        if (gap > limit) break
        const mapped = new Set(candidate.items.map((i) => assign(i.at.x, columns, h)).filter(Boolean))
        if (mapped.size < 2) break
        pitch ??= gap
        rows.push(candidate)
        previous = candidate.y
      }
      return rows
    }

    let direction: 'up' | 'down'
    let rowBands: Band[]
    if (convention.bom.direction === 'auto') {
      const up = walk('up')
      const down = walk('down')
      ;[direction, rowBands] = up.length > down.length ? ['up', up] : ['down', down]
    } else {
      direction = convention.bom.direction
      rowBands = walk(direction)
    }

    const rows = rowBands.map((b) => {
      const cells: Record<string, BomCell> = {}
      for (const item of [...b.items].sort((x, y) => x.at.x - y.at.x)) {
        const key = assign(item.at.x, columns, h)
        if (!key) continue
        const cell = cells[key]
        if (cell) {
          cell.value = `${cell.value} ${item.text}`
          cell.sourceIds.push(item.id)
        } else {
          cells[key] = { value: item.text, sourceIds: [item.id] }
        }
      }
      return { cells, y: b.y }
    })

    const textIds = [...headerIds, ...rowBands.flatMap((b) => b.items.map((i) => i.id))]
    for (const id of textIds) used.add(id)
    const first = [...header.values()].sort((a, b) => a.item.at.x - b.item.at.x)[0]!.item
    tables.push({
      id: `BOM${tables.length + 1}`,
      columns,
      rows,
      direction,
      headerIds,
      textIds,
      anchor: first.at,
      missingColumns: required.filter((r) => !header.has(r.key)).map((r) => r.label)
    })
  }
  return tables
}

/** The column whose header starts at or left of x (allowing a little slack). */
function assign(x: number, columns: ReadonlyArray<{ key: string; x: number }>, h: number): string | undefined {
  let found: string | undefined
  for (const column of columns) if (column.x - 1.5 * h <= x) found = column.key
  return found
}

export interface BomRecord {
  table: string
  frame?: string
  values: Record<string, string>
  sourceIds: string[]
}

/** Rows as flat records, in item order when the item column is numeric. */
export function bomRecords(table: BomTable, frame?: string): BomRecord[] {
  const records = table.rows.map((row) => ({
    table: table.id,
    ...(frame ? { frame } : {}),
    values: Object.fromEntries(Object.entries(row.cells).map(([k, c]) => [k, c.value])),
    sourceIds: Object.values(row.cells).flatMap((c) => c.sourceIds)
  }))
  const numeric = records.every((r) => /^\d+$/.test(r.values.item ?? ''))
  return numeric ? records.sort((a, b) => Number(a.values.item) - Number(b.values.item)) : records
}
