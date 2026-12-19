import { AcGiLineWeight } from '@mlightcad/data-model'

import { PDF_POINTS_PER_MM } from './AcPdfUnits.js'

/**
 * AutoCAD LWDEFAULT initial value: 0.25 mm (hundredths of a millimetre).
 */
export const AC_PDF_LWDEFAULT_HUNDREDTHS_MM = AcGiLineWeight.LineWeight025

export interface AcPdfResolveLineWeightOptions {
  layerWeight?: AcGiLineWeight
  blockWeight?: AcGiLineWeight
  /** Hundredths of a millimetre; defaults to LWDEFAULT (25). */
  lwdefault?: number
}

/**
 * Resolves a symbolic AutoCAD lineweight to hundredths of a millimetre.
 *
 * @returns Concrete hundredths-mm, or `null` when still unresolved.
 */
export function acPdfResolveLineWeightHundredthsMm(
  lineWeight: AcGiLineWeight,
  options: AcPdfResolveLineWeightOptions = {}
): number | null {
  if (lineWeight === AcGiLineWeight.ByLayer) {
    if (options.layerWeight == null) return null
    return acPdfResolveLineWeightHundredthsMm(options.layerWeight, {
      ...options,
      layerWeight: undefined
    })
  }
  if (lineWeight === AcGiLineWeight.ByBlock) {
    if (options.blockWeight != null) {
      return acPdfResolveLineWeightHundredthsMm(options.blockWeight, {
        ...options,
        blockWeight: undefined
      })
    }
    return options.lwdefault ?? AC_PDF_LWDEFAULT_HUNDREDTHS_MM
  }
  if (
    lineWeight === AcGiLineWeight.ByLineWeightDefault ||
    lineWeight === AcGiLineWeight.ByDIPs
  ) {
    return options.lwdefault ?? AC_PDF_LWDEFAULT_HUNDREDTHS_MM
  }
  if (lineWeight < 0) {
    return null
  }
  return lineWeight
}

/**
 * Resolves a lineweight to absolute millimetres for plotting.
 *
 * AutoCAD lineweights are physical millimetres on paper (unless Scale
 * Lineweights is on). They are independent of INSUNITS.
 */
export function acPdfResolveLineWeightMm(
  lineWeight: AcGiLineWeight,
  options: AcPdfResolveLineWeightOptions = {}
): number | null {
  const hundredths = acPdfResolveLineWeightHundredthsMm(lineWeight, options)
  if (hundredths == null) return null
  return hundredths / 100
}

/**
 * Converts absolute millimetres into PDF user-space units given the page CTM
 * scale (drawing units → PDF points).
 *
 * With Scale Lineweights **off** (AutoCAD default), plotted width on paper is
 * always `mm` regardless of fit/plot scale:
 * `userWidth * layout.scale = mm * PDF_POINTS_PER_MM`.
 *
 * @param mm - Absolute stroke width in millimetres
 * @param pageScale - Page CTM scale (drawing units → PDF points)
 */
export function acPdfLineWeightMmToUserSpace(
  mm: number,
  pageScale: number
): number {
  if (!(mm > 0)) {
    return 0
  }
  const scale = Math.abs(pageScale)
  if (!(scale > 0)) {
    return mm * PDF_POINTS_PER_MM
  }
  return (mm * PDF_POINTS_PER_MM) / scale
}

/**
 * Scale Lineweights **on**: keep width in paper drawing units so the page CTM
 * shrinks/grows the stroke with the plot (AutoCAD plot option).
 *
 * @param mm - Absolute authored lineweight in millimetres
 * @param mmPerDrawingUnit - 1 for mm paper, 25.4 for inch paper
 */
export function acPdfLineWeightMmToScaledDrawingUnits(
  mm: number,
  mmPerDrawingUnit: number
): number {
  if (!(mm > 0) || !(mmPerDrawingUnit > 0)) {
    return 0
  }
  return mm / mmPerDrawingUnit
}
