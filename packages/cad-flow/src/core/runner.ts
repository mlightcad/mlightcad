import { bomRecords, findBoms } from './bom.js'
import type { ConventionPack } from './conventions.js'
import { detectConvention, GENERIC } from './conventions.js'
import { type DimensionRow, readDimension } from './dimensions.js'
import { collectEntities, type EntitySnapshot, textItems } from './entities.js'
import type { FlowDrawing } from './flowTypes.js'
import { detectFrames, frameAt } from './frames.js'
import {
  type DrawingSummaryDoc,
  summarizeDrawing,
  SUMMARY_COLUMNS,
  type SummaryProfile,
  summaryRow
} from './summary.js'
import { readTitleBlock, type TitleBlock } from './titleBlock.js'
import type { Cell } from './xlsx.js'

export type CheckLevel = 'pass' | 'warn' | 'fail'

export interface FlowCheck {
  level: CheckLevel
  message: string
}

export interface FlowTable {
  /** Sheet name and result heading. */
  title: string
  columns: string[]
  rows: Cell[][]
  /** Entity ids for each row, for "Locate" in the results panel. */
  sourceIds: string[][]
  /** Richer JSON document for JSON export. */
  json: unknown
}

export interface FlowResult {
  task: string
  /** Representative convention; use `conventions` for a multi-drawing batch. */
  convention: ConventionPack
  /** All distinct conventions when a batch mixed packs; absent for one pack. */
  conventions?: readonly ConventionPack[]
  tables: FlowTable[]
  checks: FlowCheck[]
  /** Optional LLM-generated narrative (currently only for the summary task). */
  narrative?: string
}

/** Task ids of the four deterministic extraction workflows. */
export type ExtractionTask = 'title-block' | 'bom' | 'dimensions' | 'summary'

function snapshot(drawing: FlowDrawing): EntitySnapshot[] {
  return collectEntities(drawing)
}

function framesAndTexts(
  entities: EntitySnapshot[],
  convention: ConventionPack
) {
  const frames = detectFrames(entities, convention)
  const texts = textItems(entities)
  return { frames, texts }
}

function cellsOf(block: TitleBlock, convention: ConventionPack): Cell[] {
  return [
    block.frame,
    ...convention.titleBlock.fields.map(
      spec => block.fields[spec.key]?.value ?? ''
    ),
    block.missing.join('、')
  ]
}

function titleBlockResult(
  _drawing: FlowDrawing,
  entities: EntitySnapshot[],
  convention: ConventionPack
): FlowResult {
  const { frames, texts } = framesAndTexts(entities, convention)
  const blocks = frames.map(frame => readTitleBlock(frame, texts, convention))
  const columns = [
    'Frame',
    ...convention.titleBlock.fields.map(spec => spec.label),
    'Missing'
  ]
  const sourceIds = blocks.map(block => [
    ...new Set(Object.values(block.fields).flatMap(field => field.sourceIds))
  ])
  const json = blocks.map(block => ({
    frame: block.frame,
    fields: Object.fromEntries(
      Object.entries(block.fields).map(([key, field]) => [key, field.value])
    ),
    missing: block.missing,
    unmatchedLabels: block.unmatchedLabels
  }))
  const checks: FlowCheck[] = [
    frames.length
      ? { level: 'pass', message: `Detected ${frames.length} drawing frame(s)` }
      : { level: 'fail', message: 'No drawing frame detected' }
  ]
  for (const block of blocks) {
    if (block.missing.length) {
      checks.push({
        level: 'warn',
        message: `${block.frame}: missing ${block.missing.join('、')}`
      })
    }
  }
  return {
    task: 'title-block',
    convention,
    tables: [
      {
        title: 'Title blocks',
        columns,
        rows: blocks.map(block => cellsOf(block, convention)),
        sourceIds,
        json
      }
    ],
    checks
  }
}

function bomResult(
  _drawing: FlowDrawing,
  entities: EntitySnapshot[],
  convention: ConventionPack
): FlowResult {
  const { frames, texts } = framesAndTexts(entities, convention)
  const tables = findBoms(texts, convention)
  const records = tables.flatMap(table => bomRecords(table, frames[0]?.id))
  const columns = [
    'Table',
    'Frame',
    ...convention.bom.columns.map(spec => spec.label)
  ]
  const sourceIds = records.map(record => record.sourceIds)
  const checks: FlowCheck[] = [
    tables.length
      ? { level: 'pass', message: `Found ${tables.length} BOM table(s)` }
      : { level: 'fail', message: 'No BOM table detected' }
  ]
  const items = records
    .map(record => Number(record.values.item))
    .filter(n => Number.isInteger(n))
  if (items.length > 1) {
    const consecutive = items.every(
      (n, i) => i === 0 || n === items[i - 1]! + 1
    )
    checks.push(
      consecutive
        ? { level: 'pass', message: 'Item numbers are consecutive' }
        : { level: 'warn', message: 'Item numbers are not consecutive' }
    )
  }
  for (const record of records) {
    const qty = Number(record.values.quantity)
    if (record.values.quantity && !(qty > 0)) {
      checks.push({
        level: 'warn',
        message: `${record.table}: invalid quantity "${record.values.quantity}"`
      })
    }
  }
  return {
    task: 'bom',
    convention,
    tables: [
      {
        title: 'BOM',
        columns,
        rows: records.map(record => [
          record.table,
          record.frame ?? '',
          ...convention.bom.columns.map(spec => record.values[spec.key] ?? '')
        ]),
        sourceIds,
        json: records
      }
    ],
    checks
  }
}

function dimensionResult(
  _drawing: FlowDrawing,
  entities: EntitySnapshot[],
  convention: ConventionPack
): FlowResult {
  const { frames } = framesAndTexts(entities, convention)
  const rows: DimensionRow[] = entities
    .filter(entity => /Dimension$/.test(entity.type))
    .map(readDimension)
  const columns = [
    'ID',
    'Kind',
    'Layer',
    'Measured',
    'Displayed',
    'Nominal',
    'Upper',
    'Lower',
    'Fit',
    'Frame',
    'Mismatch'
  ]
  const sourceIds = rows.map(row => [row.id])
  const mismatches = rows.filter(row => row.mismatch)
  const checks: FlowCheck[] = [
    rows.length
      ? { level: 'pass', message: `Read ${rows.length} dimension(s)` }
      : { level: 'fail', message: 'No dimension detected' },
    mismatches.length
      ? {
          level: 'warn',
          message: `${mismatches.length} dimension(s) show text different from measurement`
        }
      : { level: 'pass', message: 'No dimension text mismatch' }
  ]
  return {
    task: 'dimensions',
    convention,
    tables: [
      {
        title: 'Dimensions',
        columns,
        rows: rows.map(row => {
          const at = row.at ? { x: row.at.x, y: row.at.y } : undefined
          const frame = at ? frameAt(frames, at.x, at.y) : undefined
          return [
            row.id,
            row.kind,
            row.layer,
            row.measurement ?? '',
            row.displayText,
            row.nominal ?? '',
            row.upperTolerance ?? '',
            row.lowerTolerance ?? '',
            row.fit ?? '',
            frame?.id ?? '',
            row.mismatch ? 'yes' : 'no'
          ]
        }),
        sourceIds,
        json: rows
      }
    ],
    checks
  }
}

function summaryResult(
  drawing: FlowDrawing,
  entities: EntitySnapshot[],
  convention: ConventionPack,
  profile: SummaryProfile
): FlowResult {
  const { frames, texts } = framesAndTexts(entities, convention)
  const dimensions = entities
    .filter(e => /Dimension$/.test(e.type))
    .map(readDimension)
  const doc: DrawingSummaryDoc = summarizeDrawing({
    file: drawing.fileName,
    entities,
    texts,
    convention,
    confidence: 'auto',
    frames,
    dimensions: dimensions.length,
    profile
  })
  const sourceIds = doc.frames.map(frame => frame.sourceIds)
  return {
    task: 'summary',
    convention,
    tables: [
      {
        title: 'Drawing summary',
        columns: [...SUMMARY_COLUMNS],
        rows: doc.frames.map(frame => summaryRow(doc, frame)),
        sourceIds,
        json: doc
      }
    ],
    checks: [
      doc.frames.length
        ? { level: 'pass', message: `Summarized ${doc.frames.length} frame(s)` }
        : { level: 'warn', message: 'No frame could be summarized' },
      ...(doc.risks?.missingFields.length
        ? [
            {
              level: 'warn' as const,
              message: `Missing fields: ${doc.risks!.missingFields.join('、')}`
            }
          ]
        : [])
    ]
  }
}

/**
 * Runs one deterministic extraction task against an open drawing.
 *
 * @param task - Extraction task id.
 * @param drawing - Database and file name of the open drawing.
 * @param packs - Convention packs available for detection.
 * @param profile - Summary profile (only used by `summary`).
 */
export function runExtraction(
  task: ExtractionTask,
  drawing: FlowDrawing,
  packs: readonly ConventionPack[] = [GENERIC],
  profile: SummaryProfile = 'overview'
): FlowResult {
  const entities = snapshot(drawing)
  const detected = detectConvention(entities, [...packs])
  const convention = detected.convention
  switch (task) {
    case 'title-block':
      return titleBlockResult(drawing, entities, convention)
    case 'bom':
      return bomResult(drawing, entities, convention)
    case 'dimensions':
      return dimensionResult(drawing, entities, convention)
    case 'summary':
      return summaryResult(drawing, entities, convention, profile)
  }
}
