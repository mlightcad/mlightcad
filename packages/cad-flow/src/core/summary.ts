/**
 * Business-oriented drawing summaries: identity, scope, list clues, risks and
 * (separately) file health. Profiles pick which sections matter for a role;
 * CAD object counts stay in the health section, not the headline.
 */

import { bomRecords, type BomTable,findBoms } from './bom.js'
import type { ConventionPack } from './conventions.js'
import { type EntitySnapshot, type TextItem } from './entities.js'
import { type Frame } from './frames.js'
import { PROFILE_LABELS, type SummaryProfile } from './summaryProfiles.js'
import { readTitleBlock, type TitleBlock } from './titleBlock.js'

export { PROFILE_LABELS, SUMMARY_PROFILES, type SummaryProfile } from './summaryProfiles.js'

/** File name without directory; no Node `path` so this module stays importable from the client tree. */
const basename = (file: string) => {
  const i = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'))
  return i >= 0 ? file.slice(i + 1) : file
}

const PENDING_RE = /待定|待确认|甲方确认|确认中|\bTBD\b|\bTBC\b/
const NORM_RE = /防火|疏散|无障碍|节能|防水|抗震|强条|结构安全/

export interface FieldValue {
  value: string
  confidence: 'high' | 'medium' | 'low'
  source: string
  sourceIds: string[]
}

export interface FrameSummary {
  frame: string
  paper?: string
  orientation?: string
  scale?: number
  identity: Record<string, FieldValue>
  missing: string[]
  oneLiner: string
  sourceIds: string[]
}

export interface ListClue {
  table: string
  frame?: string
  rows: number
  columns: string[]
  sample: string[]
  sourceIds: string[]
}

export interface DrawingSummaryDoc {
  profile: SummaryProfile
  profileLabel: string
  file: string
  convention: string
  conventionConfidence: string
  oneLiner: string
  frames: FrameSummary[]
  content: {
    frameCount: number
    papers: string[]
    bomTables: number
    bomRows: number
    dimensionCount: number
  }
  lists?: ListClue[]
  risks?: {
    missingFields: string[]
    pendingTexts: Array<{ text: string; sourceIds: string[] }>
    normKeywords: string[]
  }
  health?: {
    entityCount: number
    byType: Record<string, number>
    byLayer: Record<string, number>
    textCount: number
  }
}

export interface SummaryInput {
  file: string
  entities: readonly EntitySnapshot[]
  texts: readonly TextItem[]
  convention: ConventionPack
  confidence: string
  frames: readonly Frame[]
  dimensions: number
  profile: SummaryProfile
}

function fieldMap(block: TitleBlock): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {}
  for (const [key, f] of Object.entries(block.fields)) {
    out[key] = {
      value: f.value,
      confidence: f.confidence,
      source: f.method === 'attribute' ? '标题栏属性' : f.method === 'inline' ? '标题栏内联' : '标题栏标签',
      sourceIds: f.sourceIds
    }
  }
  return out
}

function valueOf(identity: Record<string, FieldValue>, key: string): string {
  return identity[key]?.value?.trim() ?? ''
}

function oneLinerFor(
  identity: Record<string, FieldValue>,
  frame: Pick<Frame, 'paper' | 'scale'> | undefined,
  extras: { bomRows: number; missing: string[]; pending: number }
): string {
  const project = valueOf(identity, 'project') || valueOf(identity, 'subProject')
  const title = valueOf(identity, 'title')
  const number = valueOf(identity, 'drawingNumber')
  const revision = valueOf(identity, 'revision')
  const date = valueOf(identity, 'date')
  const discipline = valueOf(identity, 'discipline')
  const bits: string[] = []
  if (project) bits.push(project)
  if (discipline) bits.push(discipline)
  if (title) bits.push(title)
  else if (number) bits.push(`图号 ${number}`)
  else bits.push('未识别图名')
  const meta: string[] = []
  if (number && title) meta.push(`图号 ${number}`)
  if (revision) meta.push(`版本 ${revision}`)
  if (date) meta.push(date)
  if (frame?.paper) meta.push(`${frame.paper}${frame.scale && frame.scale !== 1 ? ` 1:${formatScale(frame.scale)}` : ''}`)
  if (meta.length > 0) bits.push(`（${meta.join('，')}）`)
  const scope: string[] = []
  if (extras.bomRows > 0) scope.push(`含明细表 ${extras.bomRows} 行`)
  if (extras.missing.length > 0) scope.push(`缺项：${extras.missing.slice(0, 4).join('、')}`)
  if (extras.pending > 0) scope.push(`${extras.pending} 处待确认文字`)
  if (scope.length > 0) bits.push(`；${scope.join('，')}`)
  return bits.join('')
}

const formatScale = (s: number) => (s >= 1 ? String(Number(s.toFixed(3))) : `1/${Number((1 / s).toFixed(3))}`)

function effectiveFrames(frames: readonly Frame[], entities: readonly EntitySnapshot[]): Array<Pick<Frame, 'id' | 'bounds' | 'paper' | 'orientation' | 'scale' | 'sourceIds'>> {
  if (frames.length > 0) return [...frames]
  const boxes = entities.map((e) => e.extents).filter((e): e is NonNullable<typeof e> => !!e)
  if (boxes.length === 0) return []
  return [
    {
      id: 'F0',
      bounds: {
        minX: Math.min(...boxes.map((b) => b.min.x)),
        minY: Math.min(...boxes.map((b) => b.min.y)),
        maxX: Math.max(...boxes.map((b) => b.max.x)),
        maxY: Math.max(...boxes.map((b) => b.max.y))
      },
      paper: '?',
      orientation: 'landscape',
      scale: 1,
      sourceIds: []
    }
  ]
}

function pendingTexts(texts: readonly TextItem[]): Array<{ text: string; sourceIds: string[] }> {
  const found: Array<{ text: string; sourceIds: string[] }> = []
  for (const t of texts) {
    if (!PENDING_RE.test(t.text)) continue
    found.push({ text: t.text.slice(0, 80), sourceIds: [t.id] })
    if (found.length >= 20) break
  }
  return found
}

function normKeywords(texts: readonly TextItem[]): string[] {
  const hits = new Set<string>()
  for (const t of texts) {
    const m = t.text.match(new RegExp(NORM_RE.source, 'g'))
    if (m) for (const w of m) hits.add(w)
  }
  return [...hits]
}

function listClues(tables: readonly BomTable[], frames: readonly Pick<Frame, 'id' | 'bounds'>[]): ListClue[] {
  return tables.map((t) => {
    const records = bomRecords(t)
    const frame = frames.find((f) => {
      const b = f.bounds
      return t.anchor.x >= b.minX && t.anchor.x <= b.maxX && t.anchor.y >= b.minY && t.anchor.y <= b.maxY
    })
    return {
      table: t.id,
      ...(frame ? { frame: frame.id } : {}),
      rows: records.length,
      columns: t.columns.map((c) => c.label),
      sample: records.slice(0, 5).map((r) => [r.values.item, r.values.name || r.values.partNumber, r.values.quantity].filter(Boolean).join(' ')),
      sourceIds: t.textIds.slice(0, 20)
    }
  })
}

function healthOf(entities: readonly EntitySnapshot[], texts: readonly TextItem[]) {
  const byType: Record<string, number> = {}
  const byLayer: Record<string, number> = {}
  for (const e of entities) {
    if (e.type === 'Attrib') continue
    byType[e.type] = (byType[e.type] ?? 0) + 1
    byLayer[e.layer] = (byLayer[e.layer] ?? 0) + 1
  }
  return {
    entityCount: Object.values(byType).reduce((s, n) => s + n, 0),
    byType,
    byLayer,
    textCount: texts.length
  }
}

/** Builds one file's business summary for the chosen profile. */
export function summarizeDrawing(input: SummaryInput): DrawingSummaryDoc {
  const { file, entities, texts, convention, confidence, frames, dimensions, profile } = input
  const tables = findBoms(texts, convention)
  const bomIds = new Set(tables.flatMap((t) => t.textIds))
  const bomRows = tables.reduce((s, t) => s + bomRecords(t).length, 0)
  const pending = pendingTexts(texts)
  const usedFrames = effectiveFrames(frames, entities)

  const inFrame = (at: { x: number; y: number }, f: Pick<Frame, 'bounds'>) => {
    const b = f.bounds
    return at.x >= b.minX && at.x <= b.maxX && at.y >= b.minY && at.y <= b.maxY
  }

  const frameSummaries: FrameSummary[] = usedFrames.map((f) => {
    const block = readTitleBlock(f, texts, convention, bomIds)
    const identity = fieldMap(block)
    const missingLabels = block.missing.map((k) => convention.titleBlock.fields.find((x) => x.key === k)?.label ?? k)
    const sourceIds = Object.values(identity).flatMap((v) => v.sourceIds)
    const frameBomRows = tables
      .filter((t) => inFrame(t.anchor, f))
      .reduce((s, t) => s + bomRecords(t).length, 0)
    const framePending = pending.filter((p) => {
      const item = texts.find((t) => t.id === p.sourceIds[0])
      return item ? inFrame(item.at, f) : false
    })
    return {
      frame: f.id,
      ...(f.paper !== '?' ? { paper: f.paper, orientation: f.orientation, scale: f.scale } : {}),
      identity,
      missing: missingLabels,
      oneLiner: oneLinerFor(identity, f.paper !== '?' ? f : undefined, {
        bomRows: frameBomRows,
        missing: missingLabels,
        pending: framePending.length
      }),
      sourceIds
    }
  })

  const primary = frameSummaries[0]
  const fileOneLiner =
    frameSummaries.length <= 1
      ? (primary?.oneLiner ?? `${basename(file)}：未能识别图框或标题栏`)
      : `${basename(file)}：${frameSummaries.length} 个图框（${frameSummaries
          .map((f) => valueOf(f.identity, 'drawingNumber') || f.frame)
          .join('、')}）；${bomRows > 0 ? `明细表共 ${bomRows} 行` : '无明细表'}`

  const papers = [...new Set(frameSummaries.map((f) => f.paper).filter((p): p is string => !!p))]
  const content = {
    frameCount: usedFrames.length,
    papers,
    bomTables: tables.length,
    bomRows,
    dimensionCount: dimensions
  }

  const wantLists = profile === 'quantity' || profile === 'overview' || profile === 'handover' || profile === 'archive'
  // Layer/entity census is health-profile only (docs + tool descriptions agree).
  const wantHealth = profile === 'health'

  const missingFields = [...new Set(frameSummaries.flatMap((f) => f.missing))]

  return {
    profile,
    profileLabel: PROFILE_LABELS[profile],
    file,
    convention: convention.id,
    conventionConfidence: confidence,
    oneLiner: fileOneLiner,
    frames: frameSummaries,
    content,
    ...(wantLists ? { lists: listClues(tables, usedFrames) } : {}),
    // Risks stay on every profile so runtime checks (and one-liners) share the same signal;
    // norm keywords only fill in for the review profile.
    risks: {
      missingFields,
      pendingTexts: pending,
      normKeywords: profile === 'review' ? normKeywords(texts) : []
    },
    ...(wantHealth ? { health: healthOf(entities, texts) } : {})
  }
}

/** Flat preview / export columns shared across profiles. */
export const SUMMARY_COLUMNS = ['文件', '图框', '图号', '图名', '版本', '日期', '比例', '图幅', '摘要', '缺项'] as const

export function summaryRow(doc: DrawingSummaryDoc, frame: FrameSummary): (string | number)[] {
  const id = frame.identity
  return [
    basename(doc.file),
    frame.frame,
    valueOf(id, 'drawingNumber'),
    valueOf(id, 'title'),
    valueOf(id, 'revision'),
    valueOf(id, 'date'),
    valueOf(id, 'scale'),
    frame.paper ?? '',
    frame.oneLiner,
    frame.missing.join('、')
  ]
}

