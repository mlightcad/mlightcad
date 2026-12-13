/**
 * What automations read: plain entity snapshots, the same shape cad.* scripts
 * see (`toEntitySnapshot` from cad-script-core), so every id an automation
 * reports can be highlighted in the viewer or targeted by a later script.
 */

import { type EntitySnapshot,toEntitySnapshot } from '@mlightcad/cad-script-core'
import type { AcDbEntity } from '@mlightcad/data-model'

import type { Drawing } from './flowTypes.js'

export type { EntitySnapshot }

export interface Point {
  x: number
  y: number
}

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/**
 * Model-space entities, each block reference followed by its attributes
 * (`type: 'Attrib'`, `ownerId` = the reference). Attributes carry most
 * title-block values, so automations need them; `Drawing.entities()` does not
 * list them because validators judge model-space geometry only.
 */
export function collectEntities(drawing: Drawing): EntitySnapshot[] {
  const result: EntitySnapshot[] = []
  for (const entity of drawing.database.tables.blockTable.modelSpace.newIterator()) {
    result.push(toEntitySnapshot(entity))
    const iterate = (entity as AcDbEntity & { attributeIterator?: () => Iterable<AcDbEntity> }).attributeIterator
    if (typeof iterate === 'function') {
      for (const attribute of iterate.call(entity)) result.push(toEntitySnapshot(attribute))
    }
  }
  return result
}

export function boxOf(entity: EntitySnapshot): Box | undefined {
  const e = entity.extents
  if (!e) return undefined
  const box = { minX: e.min.x, minY: e.min.y, maxX: e.max.x, maxY: e.max.y }
  return [box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite) ? box : undefined
}

export const centerOf = (box: Box): Point => ({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 })
export const areaOf = (box: Box) => (box.maxX - box.minX) * (box.maxY - box.minY)

export function contains(outer: Box, point: Point, tolerance = 0): boolean {
  return (
    point.x >= outer.minX - tolerance &&
    point.x <= outer.maxX + tolerance &&
    point.y >= outer.minY - tolerance &&
    point.y <= outer.maxY + tolerance
  )
}

export function containsBox(outer: Box, inner: Box, tolerance = 0): boolean {
  return (
    contains(outer, { x: inner.minX, y: inner.minY }, tolerance) &&
    contains(outer, { x: inner.maxX, y: inner.maxY }, tolerance)
  )
}

export const TEXT_TYPES = new Set(['Text', 'MText', 'Attrib'])

/** A text-like entity with its insertion point and cleaned string. */
export interface TextItem {
  id: string
  text: string
  /** Insertion point (or extents centre-left when there is none). */
  at: Point
  height: number
  box?: Box
  /** For attributes: the tag. */
  tag?: string
  /** For attributes: the block reference that owns it. */
  ownerId: string
  type: string
}

export function textItems(entities: readonly EntitySnapshot[]): TextItem[] {
  const items: TextItem[] = []
  for (const entity of entities) {
    if (!TEXT_TYPES.has(entity.type)) continue
    const g = (entity.geometry ?? {}) as { text?: unknown; position?: Point; height?: unknown; tag?: unknown; invisible?: unknown }
    if (g.invisible === true) continue
    const text = cleanText(typeof g.text === 'string' ? g.text : '')
    if (!text) continue
    const box = boxOf(entity)
    const at = g.position ?? (box ? { x: box.minX, y: (box.minY + box.maxY) / 2 } : undefined)
    if (!at) continue
    items.push({
      id: entity.id,
      text,
      at: { x: at.x, y: at.y },
      height: typeof g.height === 'number' && g.height > 0 ? g.height : 2.5,
      ...(box ? { box } : {}),
      ...(typeof g.tag === 'string' ? { tag: g.tag } : {}),
      ownerId: entity.ownerId,
      type: entity.type
    })
  }
  return items
}

/**
 * Plain text for a TEXT/MTEXT/ATTRIB string: DXF control codes (`%%c` → Ø,
 * `%%d` → °, `%%p` → ±), MTEXT formatting (`\P` paragraphs, `{\f...;}` fonts,
 * `\S1^2;` stacks) and surrounding whitespace removed.
 */
export function cleanText(raw: string): string {
  return raw
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%%/g, '%')
    .replace(/%%[uUoO]/g, '')
    .replace(/\\[Pp]/g, '\n')
    .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, (_m, a: string, b: string) => `${a.trim()}/${b.trim()}`)
    .replace(/\\[fFcCHhTtQqWwAa][^;]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/\\~/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim()
}

/** Normalises a label for alias matching: no spaces, colons or case. */
export const normalizeLabel = (value: string) => value.replace(/[\s:：_\-.]/g, '').toUpperCase()
