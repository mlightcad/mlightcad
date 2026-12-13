/**
 * Reads title blocks (标题栏 / 图签), one per frame.
 *
 * Two forms, tried in order:
 * 1. attributes of a block reference inside the frame — the tag names the field;
 * 2. label + value texts — a text matching a field name (图号, SCALE, …), and the
 *    nearest non-label text to its right (or just below), or the value written
 *    after a colon in the same text ("图号：FL-001").
 *
 * When a field name appears more than once in a frame (a BOM header also says
 * 名称 and 材料), the occurrence nearest the frame's bottom-right corner wins,
 * where GB/ISO put the title block. Texts that belong to a BOM are excluded.
 */

import type { ConventionPack, FieldSpec } from './conventions.js'
import { type Box, normalizeLabel, type TextItem } from './entities.js'

export interface TitleField {
  value: string
  /** The label text found, or the attribute tag. */
  label: string
  method: 'attribute' | 'label' | 'inline'
  sourceIds: string[]
  confidence: 'high' | 'medium' | 'low'
}

export interface TitleBlock {
  frame: string
  fields: Record<string, TitleField>
  /** Required fields of the pack that were not found. */
  missing: string[]
  /**
   * Label-like texts in the title-block corner that no field claimed (short,
   * no digits, not used as a value). When a field is missing, one of these is
   * usually its label under another name: what a company pack should learn.
   */
  unmatchedLabels: string[]
}

const inBox = (box: Box, item: TextItem) =>
  item.at.x >= box.minX && item.at.x <= box.maxX && item.at.y >= box.minY && item.at.y <= box.maxY

function fieldFor(label: string, fields: readonly FieldSpec[]): FieldSpec | undefined {
  const key = normalizeLabel(label)
  return fields.find((f) => f.aliases.some((a) => normalizeLabel(a) === key))
}

/** "图号：FL-001" / "SCALE: 1:2" → field + value. Only a colon or full-width colon splits. */
function inlineField(text: string, fields: readonly FieldSpec[]): { spec: FieldSpec; label: string; value: string } | undefined {
  const match = /^([^:：]{1,16})[:：]\s*(.+)$/.exec(text)
  if (!match) return undefined
  const spec = fieldFor(match[1]!, fields)
  return spec ? { spec, label: match[1]!.trim(), value: match[2]!.trim() } : undefined
}

export function readTitleBlock(
  frame: { id: string; bounds: Box },
  texts: readonly TextItem[],
  convention: ConventionPack,
  excludeIds: ReadonlySet<string> = new Set()
): TitleBlock {
  const specs = convention.titleBlock.fields
  const inside = texts.filter((t) => inBox(frame.bounds, t) && !excludeIds.has(t.id))
  const fields: Record<string, TitleField> = {}

  // 1. Attributes.
  for (const t of inside) {
    if (!t.tag) continue
    const spec = fieldFor(t.tag, specs)
    if (spec && !fields[spec.key]) {
      fields[spec.key] = { value: t.text, label: t.tag, method: 'attribute', sourceIds: [t.id, t.ownerId], confidence: 'high' }
    }
  }

  // 2. Labels and values among plain texts.
  const plain = inside.filter((t) => !t.tag)
  const corner = { x: frame.bounds.maxX, y: frame.bounds.minY }
  const distanceToCorner = (t: TextItem) => Math.hypot(corner.x - t.at.x, t.at.y - corner.y)
  const labels = new Map<string, TextItem>()
  for (const t of plain) if (fieldFor(t.text, specs)) labels.set(t.id, t)

  const byField = new Map<string, Array<{ spec: FieldSpec; item: TextItem; inline?: string; label: string }>>()
  for (const t of plain) {
    const spec = fieldFor(t.text, specs)
    const inline = spec ? undefined : inlineField(t.text, specs)
    const s = spec ?? inline?.spec
    if (!s) continue
    const list = byField.get(s.key) ?? []
    list.push({ spec: s, item: t, label: inline?.label ?? t.text, ...(inline ? { inline: inline.value } : {}) })
    byField.set(s.key, list)
  }

  const taken = new Set<string>()
  for (const [key, occurrences] of byField) {
    if (fields[key]) continue
    occurrences.sort((a, b) => distanceToCorner(a.item) - distanceToCorner(b.item))
    for (const { item, inline, label } of occurrences) {
      if (inline) {
        fields[key] = { value: inline, label, method: 'inline', sourceIds: [item.id], confidence: 'high' }
        break
      }
      const value = valueNear(item, plain, labels, taken)
      if (value) {
        taken.add(value.id)
        fields[key] = { value: value.text, label, method: 'label', sourceIds: [item.id, value.id], confidence: 'medium' }
        break
      }
    }
  }

  const used = new Set(Object.values(fields).flatMap((f) => f.sourceIds))
  const b = frame.bounds
  const unmatchedLabels = [
    ...new Set(
      plain
        .filter(
          (t) =>
            !used.has(t.id) &&
            !labels.has(t.id) &&
            t.at.x > b.minX + 0.45 * (b.maxX - b.minX) &&
            t.at.y < b.minY + 0.35 * (b.maxY - b.minY) &&
            t.text.length <= 10 &&
            !/\d/.test(t.text) &&
            !inlineField(t.text, specs)
        )
        .map((t) => t.text)
    )
  ].slice(0, 20)
  return {
    frame: frame.id,
    fields,
    missing: specs.filter((s) => s.required && !fields[s.key]).map((s) => s.label),
    unmatchedLabels
  }
}

/** Nearest non-label text to the right on the same line, else just below. */
function valueNear(
  label: TextItem,
  candidates: readonly TextItem[],
  labels: ReadonlyMap<string, TextItem>,
  taken: ReadonlySet<string>
): TextItem | undefined {
  const h = label.height
  const right = label.box?.maxX ?? label.at.x + label.text.length * h
  let best: TextItem | undefined
  let bestScore = Infinity
  for (const c of candidates) {
    if (c.id === label.id || labels.has(c.id) || taken.has(c.id)) continue
    const dy = c.at.y - label.at.y
    const dx = c.at.x - right
    let score: number | undefined
    if (Math.abs(dy) <= 0.8 * h && dx > -0.5 * h && dx < 25 * h) score = dx
    else if (dy < 0 && dy > -2.5 * h && Math.abs(c.at.x - label.at.x) < 3 * h) score = 30 * h + -dy
    if (score !== undefined && score < bestScore) {
      best = c
      bestScore = score
    }
  }
  // A value on the same line must not sit past the next label on that line.
  if (best && Math.abs(best.at.y - label.at.y) <= 0.8 * h) {
    for (const other of labels.values()) {
      if (other.id === label.id || Math.abs(other.at.y - label.at.y) > 0.8 * h) continue
      if (other.at.x > label.at.x && other.at.x < best.at.x) return undefined
    }
  }
  return best
}
