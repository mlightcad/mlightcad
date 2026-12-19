import { AcGiLineWeight } from '@mlightcad/data-model'

/**
 * AutoCAD LWDEFAULT initial value: 0.25 mm (stored as hundredths of a
 * millimetre). Used when a weight is {@link AcGiLineWeight.ByLineWeightDefault}.
 */
export const ACTR_LWDEFAULT_HUNDREDTHS_MM = AcGiLineWeight.LineWeight025

/** AutoCAD LWDEFAULT as millimetres. */
export const ACTR_LWDEFAULT_MM = ACTR_LWDEFAULT_HUNDREDTHS_MM / 100

/**
 * Model-space pixel widths at AutoCAD's default display scale
 * (LiteCAD / common ObjectARX tables with LWSCALE ≈ 7).
 *
 * Values below 0.30 mm stay 1 px; heavier weights step up so 1.00 mm ≈ 7 px
 * and 2.11 mm ≈ 14 px. Zoom does not change these widths.
 */
const MODEL_SPACE_PIXELS: Readonly<Record<number, number>> = {
  0: 1,
  5: 1,
  9: 1,
  13: 1,
  15: 1,
  18: 1,
  20: 1,
  25: 1,
  30: 2,
  35: 2,
  40: 2,
  50: 2,
  53: 3,
  60: 4,
  70: 4,
  80: 5,
  90: 6,
  100: 7,
  106: 7,
  120: 8,
  140: 9,
  158: 11,
  200: 14,
  211: 14
}

export interface AcTrResolveLineWeightOptions {
  /**
   * Concrete weight for {@link AcGiLineWeight.ByLayer} after looking up the
   * layer table. When omitted, ByLayer stays unresolved.
   */
  layerWeight?: AcGiLineWeight
  /**
   * Concrete weight for {@link AcGiLineWeight.ByBlock} after INSERT inheritance.
   * When omitted, ByBlock falls back to LWDEFAULT.
   */
  blockWeight?: AcGiLineWeight
  /**
   * Hundredths-of-mm for {@link AcGiLineWeight.ByLineWeightDefault}.
   * Defaults to {@link ACTR_LWDEFAULT_HUNDREDTHS_MM}.
   */
  lwdefault?: number
}

/**
 * Resolves a possibly symbolic AutoCAD lineweight to hundredths of a
 * millimetre, or `null` when it cannot be resolved to a concrete plot width.
 *
 * @param lineWeight - Entity / layer lineweight enum value
 * @param options - ByLayer / ByBlock / LWDEFAULT overrides
 */
export function actrResolveLineWeightHundredthsMm(
  lineWeight: AcGiLineWeight,
  options: AcTrResolveLineWeightOptions = {}
): number | null {
  if (lineWeight === AcGiLineWeight.ByLayer) {
    if (options.layerWeight == null) return null
    return actrResolveLineWeightHundredthsMm(options.layerWeight, {
      ...options,
      layerWeight: undefined
    })
  }
  if (lineWeight === AcGiLineWeight.ByBlock) {
    if (options.blockWeight != null) {
      return actrResolveLineWeightHundredthsMm(options.blockWeight, {
        ...options,
        blockWeight: undefined
      })
    }
    return options.lwdefault ?? ACTR_LWDEFAULT_HUNDREDTHS_MM
  }
  if (lineWeight === AcGiLineWeight.ByLineWeightDefault) {
    return options.lwdefault ?? ACTR_LWDEFAULT_HUNDREDTHS_MM
  }
  if (lineWeight === AcGiLineWeight.ByDIPs) {
    return options.lwdefault ?? ACTR_LWDEFAULT_HUNDREDTHS_MM
  }
  if (lineWeight < 0) {
    return null
  }
  return lineWeight
}

/**
 * Resolves a lineweight to millimetres for plot / paper-space display.
 *
 * @returns Millimetres, or `null` when unresolved. Weight `0` returns `0`
 *   (device hairline / one pixel on screen).
 */
export function actrResolveLineWeightMm(
  lineWeight: AcGiLineWeight,
  options: AcTrResolveLineWeightOptions = {}
): number | null {
  const hundredths = actrResolveLineWeightHundredthsMm(lineWeight, options)
  if (hundredths == null) return null
  return hundredths / 100
}

/**
 * Model-space display width in device pixels (LWDISPLAY on).
 *
 * Matches AutoCAD: fixed screen pixels, independent of zoom. Weight `0` and
 * anything at or below 0.25 mm at the default scale is 1 px.
 */
export function actrLineWeightToModelSpacePixels(
  lineWeight: AcGiLineWeight,
  options: AcTrResolveLineWeightOptions = {}
): number {
  const hundredths = actrResolveLineWeightHundredthsMm(lineWeight, options)
  if (hundredths == null || hundredths <= 0) {
    return 1
  }
  const mapped = MODEL_SPACE_PIXELS[hundredths]
  if (mapped != null) {
    return mapped
  }
  // Non-standard values: interpolate between neighbours.
  const keys = Object.keys(MODEL_SPACE_PIXELS)
    .map(Number)
    .sort((a, b) => a - b)
  let lo = keys[0]!
  let hi = keys[keys.length - 1]!
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!
    if (k <= hundredths) lo = k
    if (k >= hundredths) {
      hi = k
      break
    }
  }
  if (lo === hi) {
    return MODEL_SPACE_PIXELS[lo] ?? 1
  }
  const t = (hundredths - lo) / (hi - lo)
  const a = MODEL_SPACE_PIXELS[lo] ?? 1
  const b = MODEL_SPACE_PIXELS[hi] ?? a
  return Math.max(1, Math.round(a + (b - a) * t))
}

/**
 * Paper-space / plot stroke width in drawing units for a physical millimetre
 * width. AutoCAD layouts use millimetres or inches as paper units.
 *
 * @param mm - Absolute lineweight in millimetres
 * @param mmPerDrawingUnit - Millimetres represented by one drawing unit
 *   (1 for mm paper, 25.4 for inch paper)
 */
export function actrLineWeightMmToDrawingUnits(
  mm: number,
  mmPerDrawingUnit: number
): number {
  if (!(mm > 0) || !(mmPerDrawingUnit > 0)) {
    return 0
  }
  return mm / mmPerDrawingUnit
}

/**
 * Converts an absolute millimetre lineweight into screen pixels for paper
 * space, where widths scale with zoom (unlike model space).
 *
 * @param mm - Absolute lineweight in millimetres
 * @param mmPerDrawingUnit - Paper unit size in mm (1 or 25.4)
 * @param pixelsPerDrawingUnit - Current view scale (canvas px per DU)
 */
export function actrLineWeightMmToPaperSpacePixels(
  mm: number,
  mmPerDrawingUnit: number,
  pixelsPerDrawingUnit: number
): number {
  const world = actrLineWeightMmToDrawingUnits(mm, mmPerDrawingUnit)
  if (!(world > 0) || !(pixelsPerDrawingUnit > 0)) {
    return 1
  }
  return Math.max(1, world * pixelsPerDrawingUnit)
}
