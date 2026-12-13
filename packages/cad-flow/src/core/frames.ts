/**
 * Finds drawing frames (图框): rectangles the size of a standard sheet at a
 * standard scale, drawn as a closed polyline, as four lines, or as a frame
 * block. A sheet set has several side by side; each becomes one frame.
 */

import type { ConventionPack } from './conventions.js'
import { type Box, boxOf, containsBox, type EntitySnapshot } from './entities.js'

export interface Frame {
  /** `F1`, `F2`, … in reading order: rows top to bottom, then left to right. */
  id: string
  bounds: Box
  /** Inner border, when the paper border and the frame line are both drawn. */
  inner?: Box
  paper: string
  orientation: 'landscape' | 'portrait'
  /** Drawing units per paper millimetre. */
  scale: number
  source: 'polyline' | 'lines' | 'block'
  /** Entities that draw the border. */
  sourceIds: string[]
}

/** ISO 216 A-series, mm. */
const PAPER: ReadonlyArray<[string, number, number]> = [
  ['A0', 1189, 841],
  ['A1', 841, 594],
  ['A2', 594, 420],
  ['A3', 420, 297],
  ['A4', 297, 210]
]

/**
 * GB/T 14689 inner frames: with a binding margin (a = 25, c = 10 for A0–A2,
 * 5 for A3–A4) and without one (e = 20 for A0–A1, 10 for A2–A4).
 */
const INNER: ReadonlyArray<[string, number, number]> = PAPER.flatMap(([name, l, w]) => {
  const c = name === 'A3' || name === 'A4' ? 5 : 10
  const e = name === 'A0' || name === 'A1' ? 20 : 10
  return [
    [name, l - 25 - c, w - 2 * c],
    [name, l - 2 * e, w - 2 * e]
  ] as Array<[string, number, number]>
})

const SCALES = [1, 2, 2.5, 4, 5, 10, 15, 20, 25, 40, 50, 75, 100, 150, 200, 250, 300, 500, 1000]
const NICE_SCALES = [...SCALES, ...SCALES.slice(1).map((s) => 1 / s)]

interface SizeMatch {
  paper: string
  scale: number
  inner: boolean
  orientation: 'landscape' | 'portrait'
}

/**
 * Matches a rectangle to a sheet (or inner frame) size at a standard scale,
 * within 1 %. The closest fit wins: 420 × 297 is A3 at 1:1, not A1 at 1:2.
 */
export function matchPaper(width: number, height: number): SizeMatch | undefined {
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  if (!(short > 0)) return undefined
  const orientation = width >= height ? 'landscape' : 'portrait'
  let best: (SizeMatch & { error: number }) | undefined
  for (const [table, inner] of [[PAPER, false], [INNER, true]] as const) {
    for (const [paper, l, w] of table) {
      const nice = NICE_SCALES.find((s) => Math.abs(long / l - s) / s < 0.01)
      if (nice === undefined) continue
      const error = Math.abs(long / nice - l) / l + Math.abs(short / nice - w) / w
      if (error > 0.02) continue
      if (!best || error < best.error - 1e-9) best = { paper, scale: nice, inner, orientation, error }
    }
  }
  if (!best) return undefined
  const { error: _error, ...match } = best
  return match
}

interface Candidate {
  bounds: Box
  match: SizeMatch
  source: Frame['source']
  sourceIds: string[]
}

const round = (v: number) => Math.round(v * 100) / 100

/** Axis-aligned rectangle from a closed polyline's vertices, if it is one. */
function polylineRect(points: Array<{ x: number; y: number }>, closed: boolean): Box | undefined {
  let pts = points
  if (pts.length === 5 && round(pts[0]!.x) === round(pts[4]!.x) && round(pts[0]!.y) === round(pts[4]!.y)) pts = pts.slice(0, 4)
  else if (!closed) return undefined
  if (pts.length !== 4) return undefined
  const xs = new Set(pts.map((p) => round(p.x)))
  const ys = new Set(pts.map((p) => round(p.y)))
  if (xs.size !== 2 || ys.size !== 2) return undefined
  // Each consecutive edge must be horizontal or vertical.
  for (let i = 0; i < 4; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % 4]!
    if (round(a.x) !== round(b.x) && round(a.y) !== round(b.y)) return undefined
  }
  const [x0, x1] = [...xs].sort((a, b) => a - b)
  const [y0, y1] = [...ys].sort((a, b) => a - b)
  return { minX: x0!, minY: y0!, maxX: x1!, maxY: y1! }
}

/** Rectangles drawn as four separate lines whose ends meet exactly. */
function lineRects(entities: readonly EntitySnapshot[]): Array<{ box: Box; ids: string[] }> {
  // horizontal lines by "x0,x1" -> y -> id ; vertical lines by "y0,y1" -> x -> id
  const horizontal = new Map<string, Map<number, string>>()
  const vertical = new Map<string, Map<number, string>>()
  for (const e of entities) {
    if (e.type !== 'Line') continue
    const g = e.geometry as { start: { x: number; y: number }; end: { x: number; y: number } }
    const [sx, sy, ex, ey] = [round(g.start.x), round(g.start.y), round(g.end.x), round(g.end.y)]
    if (sy === ey && sx !== ex) {
      const key = `${Math.min(sx, ex)},${Math.max(sx, ex)}`
      if (!horizontal.has(key)) horizontal.set(key, new Map())
      horizontal.get(key)!.set(sy, e.id)
    } else if (sx === ex && sy !== ey) {
      const key = `${Math.min(sy, ey)},${Math.max(sy, ey)}`
      if (!vertical.has(key)) vertical.set(key, new Map())
      vertical.get(key)!.set(sx, e.id)
    }
  }
  const rects: Array<{ box: Box; ids: string[] }> = []
  for (const [key, byY] of horizontal) {
    if (byY.size < 2 || byY.size > 400) continue
    const [x0, x1] = key.split(',').map(Number) as [number, number]
    const ys = [...byY.keys()].sort((a, b) => a - b)
    for (let i = 0; i < ys.length; i++) {
      for (let j = i + 1; j < ys.length; j++) {
        const [y0, y1] = [ys[i]!, ys[j]!]
        // Only sheet-sized rectangles matter; skip the pair before the vertical lookup.
        if (!matchPaper(x1 - x0, y1 - y0)) continue
        const sides = vertical.get(`${y0},${y1}`)
        if (!sides?.has(x0) || !sides.has(x1)) continue
        rects.push({
          box: { minX: x0, minY: y0, maxX: x1, maxY: y1 },
          ids: [byY.get(y0)!, byY.get(y1)!, sides.get(x0)!, sides.get(x1)!]
        })
      }
    }
  }
  return rects
}

const sameBox = (a: Box, b: Box, tol: number) =>
  Math.abs(a.minX - b.minX) <= tol &&
  Math.abs(a.minY - b.minY) <= tol &&
  Math.abs(a.maxX - b.maxX) <= tol &&
  Math.abs(a.maxY - b.maxY) <= tol

export function detectFrames(entities: readonly EntitySnapshot[], convention: ConventionPack): Frame[] {
  const candidates: Candidate[] = []
  const push = (bounds: Box, source: Frame['source'], sourceIds: string[]) => {
    const match = matchPaper(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
    if (match) candidates.push({ bounds, match, source, sourceIds })
  }

  for (const e of entities) {
    if (e.type === 'Polyline' || e.type === '2dPolyline') {
      const g = e.geometry as { points?: Array<{ x: number; y: number }>; closed?: boolean } | undefined
      const box = g?.points ? polylineRect(g.points, g.closed === true) : undefined
      if (box) push(box, 'polyline', [e.id])
    } else if (e.type === 'BlockReference') {
      const name = String((e.geometry as { name?: unknown } | undefined)?.name ?? '')
      const box = boxOf(e)
      if (box && convention.frameBlockPattern.test(name)) push(box, 'block', [e.id])
    }
  }
  for (const rect of lineRects(entities)) push(rect.box, 'lines', rect.ids)

  // Merge duplicates and pair each paper border with the inner frame inside it.
  const frames: Array<Omit<Frame, 'id'>> = []
  const ordered = candidates.filter((c) => holdsASheet(c, entities)).sort(
    (a, b) => (b.bounds.maxX - b.bounds.minX) * (b.bounds.maxY - b.bounds.minY) - (a.bounds.maxX - a.bounds.minX) * (a.bounds.maxY - a.bounds.minY)
  )
  for (const c of ordered) {
    const tol = Math.max(c.match.scale * 0.5, 1e-6)
    const same = frames.find((f) => sameBox(f.bounds, c.bounds, tol))
    if (same) {
      same.sourceIds.push(...c.sourceIds)
      continue
    }
    const outer = frames.find((f) => containsBox(f.bounds, c.bounds, tol))
    if (outer) {
      // A sheet-sized rectangle inside another frame is its inner border, not a new sheet.
      if (!outer.inner && c.match.inner) {
        outer.inner = c.bounds
        outer.sourceIds.push(...c.sourceIds)
      }
      continue
    }
    frames.push({
      bounds: c.bounds,
      paper: c.match.paper,
      orientation: c.match.orientation,
      scale: c.match.scale,
      source: c.source,
      sourceIds: [...c.sourceIds]
    })
  }

  // Reading order: rows from the top, left to right within a row.
  const rowTolerance = (f: Omit<Frame, 'id'>) => (f.bounds.maxY - f.bounds.minY) / 2
  frames.sort((a, b) => {
    if (Math.abs(a.bounds.maxY - b.bounds.maxY) > Math.min(rowTolerance(a), rowTolerance(b))) return b.bounds.maxY - a.bounds.maxY
    return a.bounds.minX - b.bounds.minX
  })
  return frames.map((f, i) => ({ id: `F${i + 1}`, ...f }))
}

/**
 * A sheet-sized rectangle is only a frame when it holds a sheet: at least 10
 * other entities and 3 texts (a title block has more). This rejects a table
 * top or a door panel that happens to have A-series proportions.
 */
function holdsASheet(frame: Candidate, entities: readonly EntitySnapshot[]): boolean {
  const own = new Set(frame.sourceIds)
  const scale = frame.match.scale
  let count = 0
  let texts = 0
  for (const e of entities) {
    if (own.has(e.id)) continue
    const box = boxOf(e)
    if (!box || !containsBox(frame.bounds, box, scale * 0.5)) continue
    count += 1
    if (e.type === 'Text' || e.type === 'MText' || e.type === 'Attrib') texts += 1
    if (count >= 10 && texts >= 3) return true
  }
  return false
}

/** The frame a point falls in (innermost when frames nest), if any. */
export function frameAt(frames: readonly Frame[], x: number, y: number): Frame | undefined {
  let best: Frame | undefined
  for (const f of frames) {
    const b = f.bounds
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue
    if (!best || (b.maxX - b.minX) * (b.maxY - b.minY) < (best.bounds.maxX - best.bounds.minX) * (best.bounds.maxY - best.bounds.minY)) best = f
  }
  return best
}
