/**
 * Aggregation helpers for tasks that run against every attached drawing.
 *
 * The agent still calls each `flow_*` task tool once, but the tool now loops
 * over all applicable attachments. These pure functions combine the per-file
 * results into the single `FlowResult` consumed by the text answer and the
 * on-demand Excel workbook. They are DOM-free so they can be unit tested.
 */
import type { ConventionPack } from './conventions.js'
import type { FlowResult } from './runner.js'

/** One extraction result paired with the source drawing's file name. */
export interface NamedFlowResult {
  fileName: string
  result: FlowResult
}

/**
 * Combines per-drawing extraction results into one report. Table titles and
 * check messages are prefixed with the source file so every value stays
 * attributable, and Excel sheet names remain unique even when two drawings
 * both contain a "BOM" table.
 */
export function mergeFlowResults(
  entries: readonly NamedFlowResult[]
): FlowResult {
  if (!entries.length) throw new Error('No drawings were processed')

  // Files picked from different folders can share a name; label each one
  // distinctly so the text answer and Excel sheets stay attributable.
  const seen = new Map<string, number>()
  const labels = entries.map(({ fileName }) => {
    const count = (seen.get(fileName) ?? 0) + 1
    seen.set(fileName, count)
    return count === 1 ? fileName : `${fileName} (${count})`
  })
  const tables = entries.flatMap(({ result }, index) =>
    result.tables.map(table => ({
      ...table,
      title: `${labels[index]} · ${table.title}`
    }))
  )
  const checks = [
    {
      level: 'pass' as const,
      message: `Processed ${entries.length} drawing${entries.length === 1 ? '' : 's'}`
    },
    ...entries.flatMap(({ result }, index) =>
      result.checks.map(check => ({
        level: check.level,
        message: `${labels[index]}: ${check.message}`
      }))
    )
  ]
  // Different drawings can match different convention packs. Keep every
  // distinct pack so the agent never claims the first file's convention for
  // the whole batch.
  const byId = new Map<string, ConventionPack>()
  for (const { result } of entries) {
    byId.set(result.convention.id, result.convention)
  }
  const conventions = [...byId.values()]
  return {
    task: entries[0]!.result.task,
    convention: entries[0]!.result.convention,
    ...(conventions.length > 1 ? { conventions } : {}),
    tables,
    checks
  }
}
