import type { AcPdfPoint } from '../renderer/AcPdfStyle.js'

/** One AutoCAD hatch pattern definition line. */
export interface AcPdfHatchPatternLine {
  angle: number
  base: { x: number; y: number }
  offset: { x: number; y: number }
  dashLengths: number[]
}

const EPS = 1e-9
const MAX_PATTERN_LINES = 8000

function rotate(x: number, y: number, angle: number): { x: number; y: number } {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: c * x - s * y, y: c * y + s * x }
}

function pointInEvenOdd(
  x: number,
  y: number,
  loops: ReadonlyArray<ReadonlyArray<AcPdfPoint>>
): boolean {
  let inside = false
  for (const loop of loops) {
    const n = loop.length
    if (n < 3) {
      continue
    }
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = loop[i].y
      const yj = loop[j].y
      const xi = loop[i].x
      const xj = loop[j].x
      const intersect =
        yi > y !== yj > y &&
        x < ((xj - xi) * (y - yi)) / (yj - yi + (yj === yi ? EPS : 0)) + xi
      if (intersect) {
        inside = !inside
      }
    }
  }
  return inside
}

function segmentIntersectT(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): number | null {
  const rX = bx - ax
  const rY = by - ay
  const sX = dx - cx
  const sY = dy - cy
  const den = rX * sY - rY * sX
  if (Math.abs(den) < EPS) {
    return null
  }
  const t = ((cx - ax) * sY - (cy - ay) * sX) / den
  const u = ((cx - ax) * rY - (cy - ay) * rX) / den
  if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) {
    return null
  }
  return Math.min(1, Math.max(0, t))
}

/**
 * Clips an infinite-direction segment to even-odd hatch loops.
 */
export function clipSegmentToLoops(
  a: AcPdfPoint,
  b: AcPdfPoint,
  loops: AcPdfPoint[][]
): Array<[AcPdfPoint, AcPdfPoint]> {
  const flat: number[] = []
  clipSegmentToLoopsFlat(a.x, a.y, b.x, b.y, loops, flat)
  const out: Array<[AcPdfPoint, AcPdfPoint]> = []
  for (let i = 0; i + 3 < flat.length; i += 4) {
    out.push([
      { x: flat[i], y: flat[i + 1] },
      { x: flat[i + 2], y: flat[i + 3] }
    ])
  }
  return out
}

function clipSegmentToLoopsFlat(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  loops: ReadonlyArray<ReadonlyArray<AcPdfPoint>>,
  out: number[]
): void {
  const ts = [0, 1]
  for (const loop of loops) {
    const n = loop.length
    if (n < 2) {
      continue
    }
    for (let i = 0; i < n; i++) {
      const c = loop[i]
      const d = loop[(i + 1) % n]
      const t = segmentIntersectT(ax, ay, bx, by, c.x, c.y, d.x, d.y)
      if (t != null) {
        ts.push(t)
      }
    }
  }
  ts.sort((p, q) => p - q)
  const unique: number[] = []
  for (const t of ts) {
    if (unique.length === 0 || Math.abs(t - unique[unique.length - 1]) > 1e-8) {
      unique.push(t)
    }
  }
  const dx = bx - ax
  const dy = by - ay
  for (let i = 0; i + 1 < unique.length; i++) {
    const t0 = unique[i]
    const t1 = unique[i + 1]
    if (t1 - t0 < 1e-8) {
      continue
    }
    const mx = ax + dx * (t0 + t1) * 0.5
    const my = ay + dy * (t0 + t1) * 0.5
    if (!pointInEvenOdd(mx, my, loops)) {
      continue
    }
    out.push(ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1)
  }
}

/** Drawn length of a zero-length dash ("dot"); it consumes no period. */
const DOT_LENGTH = 0.005
/** Upper bound on dash periods walked per clipped segment. */
const MAX_DASH_PERIODS = 100000

/**
 * Splits `(ax, ay)→(bx, by)` into the visible dashes of a pattern line,
 * appending flat `[x0, y0, x1, y1]` tuples to `out`.
 *
 * @param startPos Position of `a` along the pattern line, measured from the
 *   line's own origin (base point shifted by the per-line offset), so dashes
 *   stay aligned to the pattern instead of to where the boundary clips it.
 */
function dashSegmentFlat(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  dashLengths: number[],
  startPos: number,
  out: number[][]
): void {
  const dx = bx - ax
  const dy = by - ay
  const len = Math.hypot(dx, dy)
  if (!(len > EPS)) {
    return
  }
  if (!dashLengths.length) {
    out.push([ax, ay, bx, by])
    return
  }
  let patternLen = 0
  for (const value of dashLengths) {
    patternLen += Math.abs(value)
  }
  if (!(patternLen > EPS) || len / patternLen > MAX_DASH_PERIODS) {
    out.push([ax, ay, bx, by])
    return
  }
  const ux = dx / len
  const uy = dy / len
  // Positions below are relative to `a`; walk whole periods covering [0, len].
  const phase = ((startPos % patternLen) + patternLen) % patternLen
  for (let period = -phase; period < len - EPS; period += patternLen) {
    let cursor = period
    for (const value of dashLengths) {
      const abs = Math.abs(value)
      if (value > 0) {
        const s0 = Math.max(cursor, 0)
        const s1 = Math.min(cursor + abs, len)
        if (s1 - s0 > EPS) {
          out.push([ax + ux * s0, ay + uy * s0, ax + ux * s1, ay + uy * s1])
        }
      } else if (abs < EPS && cursor >= -EPS && cursor <= len + EPS) {
        const s0 = Math.min(Math.max(cursor, 0), len)
        const s1 = Math.min(s0 + DOT_LENGTH, len)
        out.push([ax + ux * s0, ay + uy * s0, ax + ux * s1, ay + uy * s1])
      }
      cursor += abs
    }
  }
}

function loopsBox(loops: ReadonlyArray<ReadonlyArray<AcPdfPoint>>): {
  minX: number
  minY: number
  maxX: number
  maxY: number
} | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const loop of loops) {
    for (const p of loop) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
  }
  if (!Number.isFinite(minX)) {
    return null
  }
  return { minX, minY, maxX, maxY }
}

/**
 * Generates WCS stroke segments for a patterned hatch, matching the
 * Three.js hatch shader (offset in line-local space, `patternAngle` extra).
 */
export function tessellateHatchPattern(
  loops: AcPdfPoint[][],
  definitionLines: AcPdfHatchPatternLine[],
  patternAngle = 0
): AcPdfPoint[][] {
  return tessellateHatchPatternFlat(loops, definitionLines, patternAngle).map(
    seg => [
      { x: seg[0], y: seg[1] },
      { x: seg[2], y: seg[3] }
    ]
  )
}

/**
 * Same as {@link tessellateHatchPattern}, returning each segment as a flat
 * `[x0, y0, x1, y1]` tuple to avoid per-vertex `{ x, y }` allocations on
 * hatch-heavy drawings.
 */
export function tessellateHatchPatternFlat(
  loops: ReadonlyArray<ReadonlyArray<AcPdfPoint>>,
  definitionLines: AcPdfHatchPatternLine[],
  patternAngle = 0
): number[][] {
  const box = loopsBox(loops)
  if (!box || definitionLines.length === 0) {
    return []
  }
  const segments: number[][] = []
  const clippedCoords: number[] = []
  const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY, 1) * 2
  for (const line of definitionLines) {
    const angle = (line.angle || 0) + patternAngle
    const base = rotate(line.base?.x ?? 0, line.base?.y ?? 0, patternAngle)
    const offset = rotate(
      line.offset?.x ?? 0,
      line.offset?.y ?? 0,
      -(line.angle || 0)
    )
    const spacing =
      Math.abs(offset.y) > EPS ? offset.y : Math.hypot(offset.x, offset.y)
    if (!(Math.abs(spacing) > EPS)) {
      continue
    }
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const toLocalX = (x: number, y: number) =>
      c * (x - base.x) + s * (y - base.y)
    const toLocalY = (x: number, y: number) =>
      -s * (x - base.x) + c * (y - base.y)
    const cornerXs = [
      toLocalX(box.minX, box.minY),
      toLocalX(box.maxX, box.minY),
      toLocalX(box.maxX, box.maxY),
      toLocalX(box.minX, box.maxY)
    ]
    const cornerYs = [
      toLocalY(box.minX, box.minY),
      toLocalY(box.maxX, box.minY),
      toLocalY(box.maxX, box.maxY),
      toLocalY(box.minX, box.maxY)
    ]
    const minLX = Math.min(...cornerXs) - pad
    const maxLX = Math.max(...cornerXs) + pad
    const minLY = Math.min(...cornerYs)
    const maxLY = Math.max(...cornerYs)
    // A negative spacing (offset to the right of the line direction, as in
    // AR-CONC or a mirrored hatch) reverses the line indices of the box.
    const k0 = minLY / spacing
    const k1 = maxLY / spacing
    const startK = Math.floor(Math.min(k0, k1)) - 1
    const endK = Math.ceil(Math.max(k0, k1)) + 1
    const count = endK - startK + 1
    if (count > MAX_PATTERN_LINES) {
      continue
    }
    const dashes = Array.isArray(line.dashLengths) ? line.dashLengths : []
    for (let k = startK; k <= endK; k++) {
      const y = k * spacing
      const ax = base.x + c * minLX - s * y
      const ay = base.y + s * minLX + c * y
      const bx = base.x + c * maxLX - s * y
      const by = base.y + s * maxLX + c * y
      clippedCoords.length = 0
      clipSegmentToLoopsFlat(ax, ay, bx, by, loops, clippedCoords)
      // Matches the shader: linePosition = localX - localY * offset.x / offset.y
      const shift = Math.abs(offset.y) > EPS ? (y * offset.x) / offset.y : 0
      for (let ci = 0; ci + 3 < clippedCoords.length; ci += 4) {
        const cax = clippedCoords[ci]
        const cay = clippedCoords[ci + 1]
        const cbx = clippedCoords[ci + 2]
        const cby = clippedCoords[ci + 3]
        const startPos = toLocalX(cax, cay) - shift
        dashSegmentFlat(cax, cay, cbx, cby, dashes, startPos, segments)
      }
    }
  }
  return segments
}
