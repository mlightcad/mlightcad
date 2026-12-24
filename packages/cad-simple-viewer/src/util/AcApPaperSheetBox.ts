import { type AcDbLayout, acdbResolveLayoutSheet } from '@mlightcad/data-model'

import type { AcApLayoutFrameBox } from './AcApLayoutViewFraming.js'

/**
 * Default AutoCAD gray for the area outside the paper sheet
 * (`RGB(138,138,138)`).
 */
export const ACAP_PAPER_EXTERIOR_BACKGROUND = 0x8a8a8a

/**
 * Resolves the paper-space sheet rectangle for “Display paper background”.
 *
 * Delegates to `acdbResolveLayoutSheet` in `data-model`, which PDF export uses
 * too, so the sheet on screen is the area that gets plotted.
 *
 * Returns `undefined` for model-type layouts, or when neither paper size nor
 * layout limits yield a usable rectangle.
 */
export function acapResolvePaperSheetBox(
  layout: AcDbLayout | undefined | null
): AcApLayoutFrameBox | undefined {
  const box = acdbResolveLayoutSheet(layout)?.box
  return (
    box && {
      min: { x: box.min.x, y: box.min.y },
      max: { x: box.max.x, y: box.max.y }
    }
  )
}

/**
 * Chooses WebGL clear colour and whether to paint a sheet fill for the
 * active layout, given Display-paper-background prefs and a resolved sheet.
 */
export function acapResolvePaperBackgroundVisual(input: {
  isModelSpace: boolean
  displayPaperBackground: boolean
  paperAreaColor: number
  exteriorColor: number
  sheetBox: AcApLayoutFrameBox | undefined
}): {
  /** Canvas clear colour (exterior or full-canvas paper colour). */
  clearColor: number
  /** When set, a paper sheet mesh should be shown in this colour. */
  sheetFill: { color: number; box: AcApLayoutFrameBox } | undefined
} {
  const { paperAreaColor } = input
  if (input.isModelSpace) {
    return { clearColor: paperAreaColor, sheetFill: undefined }
  }
  if (
    input.displayPaperBackground &&
    input.sheetBox &&
    Number.isFinite(input.exteriorColor)
  ) {
    return {
      clearColor: input.exteriorColor >>> 0,
      sheetFill: { color: paperAreaColor, box: input.sheetBox }
    }
  }
  return { clearColor: paperAreaColor, sheetFill: undefined }
}
