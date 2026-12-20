import {
  AcDbLayout,
  AcDbPlotPaperUnits,
  AcDbPlotRotation,
  AcDbPlotType
} from '@mlightcad/data-model'

import type { AcPdfLayoutPlotSpec } from './AcPdfPageLayout.js'

/**
 * Reads paper size / units / rotation from a layout page setup.
 *
 * Unlike {@link acPdfLayoutPlotFromLayout}, this does **not** require Plot
 * Area = Layout — Model-tab page setups (Extents / Display / …) still carry
 * a physical sheet that AutoCAD uses for Fit-to-paper plotting.
 *
 * Printer unprintable margins (DXF 40–43) are omitted: PDF media has no
 * hardware border, and AutoCAD PDF export shows the full sheet. Honouring
 * the last plotter's margins (often a DWF/PC3 leftover) shifts the sheet
 * inward and clips titles drawn near the paper edge.
 *
 * Paper-space LIMMIN/LIMMAX are applied later by
 * {@link acPdfLayoutPlotFromLayout}. Model-tab limits are drawing limits,
 * not a paper sheet, so this helper leaves the plot origin at (0,0).
 */
export function acPdfPaperFromLayout(
  layout: AcDbLayout | undefined | null
): AcPdfLayoutPlotSpec | undefined {
  if (!layout) {
    return undefined
  }
  const size = layout.plotPaperSize
  const widthMm = size?.x ?? 0
  const heightMm = size?.y ?? 0
  if (!(widthMm > 0) || !(heightMm > 0)) {
    return undefined
  }
  const paperUnits =
    layout.plotPaperUnits === AcDbPlotPaperUnits.kInches ? 'inch' : 'mm'
  const rotation = plotRotationDegrees(layout.plotRotation)
  return {
    widthMm,
    heightMm,
    paperUnits,
    rotation
  }
}

/**
 * Builds an AutoCAD Layout-plot framing spec from a layout page setup.
 *
 * Returns `undefined` when paper size is missing/invalid, or when plot type
 * is not Layout (Extents/Display/Window fall back to drawable framing).
 *
 * When LIMMIN/LIMMAX match the page-setup sheet, they become the paper-space
 * origin. AutoCAD layouts often park that rectangle away from (0,0), or
 * inset it by the printable margins; plotting from (0,0) then shoves the
 * drawing into a corner of the PDF.
 */
export function acPdfLayoutPlotFromLayout(
  layout: AcDbLayout | undefined | null
): AcPdfLayoutPlotSpec | undefined {
  if (!layout) {
    return undefined
  }
  // Constructor default is kLayout. Other plot types (Extents/Display/…)
  // fall back to drawable framing until those modes are implemented.
  if (layout.plotType !== AcDbPlotType.kLayout) {
    return undefined
  }
  const spec = acPdfPaperFromLayout(layout)
  if (!spec || layout.modelType) {
    return spec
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
 * Paper-space rectangle for AutoCAD Plot Area = Layout, in drawing units.
 *
 * DXF paper size is always millimetres; when {@link AcPdfLayoutPlotSpec.paperUnits}
 * is `'inch'`, paper-space coordinates are inches so the sheet is converted.
 */
export function acPdfLayoutSheetBox(spec: AcPdfLayoutPlotSpec): {
  minX: number
  minY: number
  maxX: number
  maxY: number
} {
  const minX = spec.originX ?? 0
  const minY = spec.originY ?? 0
  const size = layoutSheetSizeDrawing(spec)
  return {
    minX,
    minY,
    maxX: minX + size.width,
    maxY: minY + size.height
  }
}

/**
 * Sheet size in layout drawing units. 90°/270° plot rotation swaps the
 * page-setup paper so a landscape title block sits on portrait media.
 */
function layoutSheetSizeDrawing(spec: AcPdfLayoutPlotSpec): {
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
  spec: AcPdfLayoutPlotSpec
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
  if (!(width > 0) || !(height > 0)) {
    return undefined
  }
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

/**
 * Returns true when paper-space content overlaps the Layout sheet rectangle.
 *
 * Title blocks drawn far from the layout sheet — common after copy/paste or
 * non-origin layout setup — fail this test; callers should then fit content
 * onto the page-setup paper instead of emitting a blank Layout plot.
 */
export function acPdfLayoutSheetIntersectsContent(
  spec: AcPdfLayoutPlotSpec,
  content: { min: { x: number; y: number }; max: { x: number; y: number }; isEmpty(): boolean }
): boolean {
  if (content.isEmpty()) {
    return false
  }
  const sheet = acPdfLayoutSheetBox(spec)
  return !(
    content.max.x < sheet.minX ||
    content.min.x > sheet.maxX ||
    content.max.y < sheet.minY ||
    content.min.y > sheet.maxY
  )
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

/**
 * Finds the layout whose block matches `blockTableRecordId`.
 */
export function acPdfFindLayoutForBlock(
  db: {
    objects?: {
      layout?: {
        newIterator?: () => Iterable<AcDbLayout>
      }
    }
  },
  blockTableRecordId: string
): AcDbLayout | undefined {
  const table = db.objects?.layout
  if (!table?.newIterator) {
    return undefined
  }
  for (const layout of table.newIterator()) {
    if (layout.blockTableRecordId === blockTableRecordId) {
      return layout
    }
  }
  return undefined
}
