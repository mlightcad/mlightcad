/**
 * Workbook layouts for the on-demand Excel export.
 *
 * The default `table` layout mirrors the result tables verbatim (a header row
 * plus one row per record). `attribute-value` transposes a single-row result
 * into two columns — attribute name and value — which is what users mean by
 * "first column is the property name, second column is the value".
 *
 * This module is deliberately DOM-free and depends on the runner / xlsx types
 * only, so the layout can be unit tested without a browser.
 */
import type { FlowResult, FlowTable } from './runner.js'
import type { Cell, Sheet } from './xlsx.js'

export type FlowExcelLayout = 'table' | 'attribute-value'

/** Localized header of an `attribute-value` sheet. */
export interface FlowExcelAttributeColumns {
  attribute: string
  value: string
}

/** Fallback used when no localized header is supplied (e.g. in unit tests). */
export const FLOW_EXCEL_ATTRIBUTE_COLUMNS: FlowExcelAttributeColumns = {
  attribute: 'Attribute',
  value: 'Value'
}

/**
 * Transposes one result table into an attribute/value sheet.
 *
 * A table with no rows still produces a valid sheet with just the header, and
 * a short row is padded with empty values so both columns always line up.
 */
export function attributeValueSheet(
  table: FlowTable,
  columns: FlowExcelAttributeColumns = FLOW_EXCEL_ATTRIBUTE_COLUMNS
): Sheet {
  const row = table.rows[0] ?? []
  return {
    name: table.title,
    rows: [
      [columns.attribute, columns.value],
      ...table.columns.map((name, i) => [name, row[i] ?? ''] as Cell[])
    ]
  }
}

/**
 * Builds the workbook sheets for one extraction result.
 *
 * The `attribute-value` layout cannot represent several records in two
 * columns, so it throws a descriptive error instead of silently dropping
 * rows or downloading a misleading workbook. The caller surfaces that text
 * to the agent, which explains the situation to the user.
 */
export function buildExcelSheets(
  result: FlowResult,
  layout: FlowExcelLayout = 'table',
  columns: FlowExcelAttributeColumns = FLOW_EXCEL_ATTRIBUTE_COLUMNS
): Sheet[] {
  if (layout === 'table') {
    return result.tables.map(table => ({
      name: table.title,
      rows: [table.columns, ...table.rows]
    }))
  }
  const multiRow = result.tables.filter(table => table.rows.length > 1)
  if (multiRow.length) {
    const details = multiRow
      .map(table => `"${table.title}" has ${table.rows.length} rows`)
      .join('; ')
    throw new Error(
      `The attribute-value layout needs a single-row result, but ${details}. ` +
        'Two columns (attribute name / value) cannot hold multiple records. ' +
        'Call the tool again with the default table layout to export every ' +
        'row, or tell the user to pick one record first.'
    )
  }
  return result.tables.map(table => attributeValueSheet(table, columns))
}
