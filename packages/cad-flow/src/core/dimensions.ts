/**
 * Collects dimensions as rows: kind, measured value, displayed text, tolerance.
 *
 * data-model does not always carry a dimension's stored measurement (a DXF
 * written without group 42 has none), so the value is computed from the
 * definition points, which is what CAD software measures anyway. A displayed
 * text that replaces the measurement (no `<>`) is an override; when its number
 * differs from the geometry, that is reported, because it is a classic
 * drawing error.
 */

import { boxOf, centerOf, cleanText, type EntitySnapshot, type Point } from './entities.js'

export type DimensionKind = 'linear' | 'aligned' | 'diameter' | 'radius' | 'angle' | 'arc' | 'ordinate' | 'other'

export interface DimensionRow {
  id: string
  kind: DimensionKind
  type: string
  layer: string
  /** Value computed from the definition points (degrees for angles). */
  measurement: number | null
  /** Text as shown on the drawing. */
  displayText: string
  /** The number shown, without prefix or tolerance. */
  nominal: number | null
  upperTolerance: number | null
  lowerTolerance: number | null
  /** ISO 286 fit, e.g. H7. */
  fit: string | null
  /** The drawing text replaces the measurement instead of showing it. */
  overridden: boolean
  /** Overridden and the shown number differs from the measurement. */
  mismatch: boolean
  at: Point | null
}

const DIMENSION = /Dimension$/
export const isDimension = (e: EntitySnapshot) => DIMENSION.test(e.type)

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

interface DimensionGeometry extends Record<string, unknown> {
  measurement?: number
  dimensionRotation?: number
  xLine1Point?: Point
  xLine2Point?: Point
  chordPoint?: Point
  farChordPoint?: Point
  center?: Point
  centerPoint?: Point
  text?: string
}

function point(value: unknown): Point {
  const candidate = value as Point | undefined
  return candidate && Number.isFinite(candidate.x) && Number.isFinite(candidate.y)
    ? candidate
    : { x: 0, y: 0 }
}

function measure(e: EntitySnapshot): { kind: DimensionKind; value: number | null } {
  const g = (e.geometry ?? {}) as DimensionGeometry
  const stored = typeof g.measurement === 'number' && Number.isFinite(g.measurement) ? g.measurement : null
  switch (e.type) {
    case 'RotatedDimension': {
      if (stored !== null) return { kind: 'linear', value: stored }
      const r = Number(g.dimensionRotation ?? 0)
      const p1 = point(g.xLine1Point)
      const p2 = point(g.xLine2Point)
      const dx = p2.x - p1.x
      const dy = p2.y - p1.y
      return { kind: 'linear', value: Math.abs(dx * Math.cos(r) + dy * Math.sin(r)) }
    }
    case 'AlignedDimension':
      return { kind: 'aligned', value: stored ?? dist(point(g.xLine1Point), point(g.xLine2Point)) }
    case 'DiametricDimension':
      return { kind: 'diameter', value: stored ?? dist(point(g.chordPoint), point(g.farChordPoint)) }
    case 'RadialDimension':
      return { kind: 'radius', value: stored ?? dist(point(g.center), point(g.chordPoint)) }
    case '3PointAngularDimension': {
      if (stored !== null) return { kind: 'angle', value: (stored * 180) / Math.PI }
      const p1 = point(g.xLine1Point)
      const c = point(g.centerPoint)
      const a1 = Math.atan2(p1.y - c.y, p1.x - c.x)
      const p2 = point(g.xLine2Point)
      const a2 = Math.atan2(p2.y - c.y, p2.x - c.x)
      let deg = (Math.abs(a2 - a1) * 180) / Math.PI
      if (deg > 180) deg = 360 - deg
      return { kind: 'angle', value: deg }
    }
    case 'ArcDimension':
      return { kind: 'arc', value: stored }
    case 'OrdinateDimension':
      return { kind: 'ordinate', value: stored }
    default:
      return { kind: 'other', value: stored }
  }
}

/** Up to 4 decimals, trailing zeros dropped. */
export const formatNumber = (n: number) => String(Number(n.toFixed(4)))

const PREFIX: Partial<Record<DimensionKind, string>> = { diameter: 'Ø', radius: 'R' }

export function readDimension(e: EntitySnapshot): DimensionRow {
  const g = (e.geometry ?? {}) as DimensionGeometry
  const { kind, value } = measure(e)
  const raw = typeof g.text === 'string' ? g.text : ''
  const measured = value === null ? '' : `${PREFIX[kind] ?? ''}${formatNumber(value)}${kind === 'angle' ? '°' : ''}`
  const overridden = raw.trim() !== '' && !raw.includes('<>')
  let displayText = cleanText(raw ? raw.replace(/<>/g, value === null ? '<>' : formatNumber(value)) : measured)
  if (!overridden && PREFIX[kind] && !displayText.startsWith(PREFIX[kind]!) && !/^[ØΦφ%]/.test(displayText)) {
    displayText = `${PREFIX[kind]}${displayText}`
  }

  const parsed = parseDimensionText(displayText)
  const mismatch =
    overridden && value !== null && parsed.nominal !== null && Math.abs(parsed.nominal - value) > Math.max(1e-6, Math.abs(value) * 1e-4) + 0.005
  const box = boxOf(e)
  const tp = g.textPosition as Point | undefined
  const at = tp && (tp.x !== 0 || tp.y !== 0) ? tp : box ? centerOf(box) : null
  return {
    id: e.id,
    kind,
    type: e.type,
    layer: e.layer,
    measurement: value === null ? null : Number(value.toFixed(6)),
    displayText,
    ...parsed,
    overridden,
    mismatch,
    at
  }
}

/**
 * Nominal value, tolerance and fit from a displayed dimension text:
 * `Ø18H7`, `120±0.1`, `50+0.1/-0.2` (an MTEXT stack after cleaning), `R5`, `30°`.
 */
export function parseDimensionText(text: string): Pick<DimensionRow, 'nominal' | 'upperTolerance' | 'lowerTolerance' | 'fit'> {
  const body = text.replace(/^[ØΦφRrMS□⌀]+\s*/, '')
  const number = /^-?\d+(?:\.\d+)?/.exec(body)
  const nominal = number ? Number(number[0]) : null
  const rest = number ? body.slice(number[0].length) : body
  let upper: number | null = null
  let lower: number | null = null
  const symmetric = /±\s*(\d+(?:\.\d+)?)/.exec(rest)
  if (symmetric) {
    upper = Number(symmetric[1])
    lower = -upper
  } else {
    const stack = /([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)/.exec(rest)
    if (stack) {
      const a = Number(stack[1])
      const b = Number(stack[2])
      upper = Math.max(a, b)
      lower = Math.min(a, b)
    }
  }
  const fit = /\b([A-Za-z]{1,2}\d{1,2})\b/.exec(rest)?.[1] ?? null
  return { nominal, upperTolerance: upper, lowerTolerance: lower, fit }
}
