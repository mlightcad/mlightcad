import {
  AcDbLayout,
  AcDbPlotPaperUnits,
  AcDbPlotRotation
} from '@mlightcad/data-model'

import type { AcApLayoutFrameBox } from './AcApLayoutViewFraming.js'

/**
 * Default AutoCAD gray for the area outside the paper sheet
 * (`RGB(138,138,138)`).
 */
export const ACAP_PAPER_EXTERIOR_BACKGROUND = 0x8a8a8a

type PaperSheetSpec = {
  widthMm: number
  heightMm: number
  paperUnits: 'inch' | 'mm'
  rotation: 0 | 90 | 180 | 270
  originX: number
  originY: number
  sheetWidth?: number
  sheetHeight?: number
}

/**
 * Resolves the paper-space sheet rectangle for “Display paper background”.
 *
 * Uses page-setup paper size (DXF stores millimetres) converted to layout
 * drawing units. When LIMMIN/LIMMAX match that size they become the origin —
 * same framing AutoCAD uses for the sheet image. Plot Area (Extents /
 * Display / Layout / …) does **not** gate display: AutoCAD still paints the
 * page-setup sheet whenever “Display paper background” is on.
 *
 * Returns `undefined` for model-type layouts, or when neither paper size nor
 * layout limits yield a usable rectangle.
 */
export function acapResolvePaperSheetBox(
  layout: AcDbLayout | undefined | null
): AcApLayoutFrameBox | undefined {
  const spec = paperSheetSpecFromLayout(layout)
  if (spec) return paperSheetBoxFromSpec(spec)
  return layoutLimitsFallbackBox(layout)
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

function paperSheetSpecFromLayout(
  layout: AcDbLayout | undefined | null
): PaperSheetSpec | undefined {
  if (!layout || layout.modelType) return undefined

  const size = layout.plotPaperSize
  const widthMm = size?.x ?? 0
  const heightMm = size?.y ?? 0
  if (!(widthMm > 0) || !(heightMm > 0)) return undefined

  const paperUnits =
    layout.plotPaperUnits === AcDbPlotPaperUnits.kInches ? 'inch' : 'mm'
  const rotation = plotRotationDegrees(layout.plotRotation)
  const spec: PaperSheetSpec = {
    widthMm,
    heightMm,
    paperUnits,
    rotation,
    originX: 0,
    originY: 0
  }

  const sheet = layoutLimitsSheet(layout, spec)
  if (sheet) {
    spec.originX = sheet.minX
    spec.originY = sheet.minY
    spec.sheetWidth = sheet.maxX - sheet.minX
    spec.sheetHeight = sheet.maxY - sheet.minY
  }
  return spec
}

/**
 * Last-resort sheet when page setup has no usable paper size: paint
 * LIMMIN/LIMMAX if they form a finite rectangle.
 */
function layoutLimitsFallbackBox(
  layout: AcDbLayout | undefined | null
): AcApLayoutFrameBox | undefined {
  if (!layout || layout.modelType) return undefined
  const limits = layout.limits
  const minX = limits?.min?.x
  const minY = limits?.min?.y
  const maxX = limits?.max?.x
  const maxY = limits?.max?.y
  if (
    minX == null ||
    minY == null ||
    maxX == null ||
    maxY == null ||
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY)
  ) {
    return undefined
  }
  if (!(maxX > minX) || !(maxY > minY)) return undefined
  return {
    min: { x: minX, y: minY },
    max: { x: maxX, y: maxY }
  }
}

function paperSheetBoxFromSpec(spec: PaperSheetSpec): AcApLayoutFrameBox {
  const size = layoutSheetSizeDrawing(spec)
  return {
    min: { x: spec.originX, y: spec.originY },
    max: { x: spec.originX + size.width, y: spec.originY + size.height }
  }
}

function layoutSheetSizeDrawing(spec: PaperSheetSpec): {
  width: number
  height: number
} {
  if (
    spec.sheetWidth != null &&
    spec.sheetHeight != null &&
    spec.sheetWidth > 0 &&
    spec.sheetHeight > 0
  ) {
    return { width: spec.sheetWidth, height: spec.sheetHeight }
  }
  const toDrawing = spec.paperUnits === 'inch' ? 1 / 25.4 : 1
  const paperW = spec.widthMm * toDrawing
  const paperH = spec.heightMm * toDrawing
  if (spec.rotation === 90 || spec.rotation === 270) {
    return { width: paperH, height: paperW }
  }
  return { width: paperW, height: paperH }
}

function layoutLimitsSheet(
  layout: AcDbLayout,
  spec: PaperSheetSpec
): { minX: number; minY: number; maxX: number; maxY: number } | undefined {
  const limits = layout.limits
  const minX = limits?.min?.x
  const minY = limits?.min?.y
  const maxX = limits?.max?.x
  const maxY = limits?.max?.y
  if (
    minX == null ||
    minY == null ||
    maxX == null ||
    maxY == null ||
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY)
  ) {
    return undefined
  }
  const width = maxX - minX
  const height = maxY - minY
  if (!(width > 0) || !(height > 0)) return undefined

  const expected = layoutSheetSizeDrawing(spec)
  const tol = spec.paperUnits === 'inch' ? 0.08 : 2
  if (
    Math.abs(width - expected.width) > tol ||
    Math.abs(height - expected.height) > tol
  ) {
    return undefined
  }
  return { minX, minY, maxX, maxY }
}

function plotRotationDegrees(
  rotation: AcDbPlotRotation | undefined
): 0 | 90 | 180 | 270 {
  switch (rotation) {
    case AcDbPlotRotation.k90degrees:
      return 90
    case AcDbPlotRotation.k180degrees:
      return 180
    case AcDbPlotRotation.k270degrees:
      return 270
    default:
      return 0
  }
}
