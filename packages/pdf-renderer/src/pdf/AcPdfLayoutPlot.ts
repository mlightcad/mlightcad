import {
  type AcDbLayout,
  acdbResolveLayoutPaper,
  acdbResolveLayoutSheet
} from '@mlightcad/data-model'

import {
  type AcPdfLayoutPlotSpec,
  type AcPdfPageOrientation,
  pdfPageNeedsTurn
} from './AcPdfPageLayout.js'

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
 * The paper-space sheet origin and plot scale are applied later by
 * {@link acPdfLayoutPlotFromLayout}. Model-tab limits are drawing limits,
 * not a paper sheet, so this helper leaves the plot origin at (0,0).
 */
export function acPdfPaperFromLayout(
  layout: AcDbLayout | undefined | null
): AcPdfLayoutPlotSpec | undefined {
  const paper = acdbResolveLayoutPaper(layout)
  return (
    paper && {
      widthMm: paper.widthMm,
      heightMm: paper.heightMm,
      paperUnits: paper.units,
      rotation: paper.rotation
    }
  )
}

/**
 * Builds the sheet framing spec of a paper-space layout.
 *
 * The sheet comes from `acdbResolveLayoutSheet` in `data-model`, the same
 * resolver the viewer uses for its paper background, so each page shows the
 * sheet seen on screen. Plot Area (Extents / Display / Window / …) does not
 * switch the page to drawable extents: geometry outside the sheet must not
 * change the page framing.
 *
 * Returns `undefined` when the page setup has no usable paper size. Model
 * layouts have no sheet and only yield their paper.
 */
export function acPdfLayoutPlotFromLayout(
  layout: AcDbLayout | undefined | null
): AcPdfLayoutPlotSpec | undefined {
  const spec = acPdfPaperFromLayout(layout)
  const sheet = acdbResolveLayoutSheet(layout)
  if (!spec || !sheet) {
    return spec
  }
  const { min, max } = sheet.box
  return {
    ...spec,
    originX: min.x,
    originY: min.y,
    sheetWidth: max.x - min.x,
    sheetHeight: max.y - min.y,
    plotScale: sheet.scale
  }
}

/**
 * Turns a plot sheet to the requested page orientation.
 *
 * - `'rotate'` (paper space): the page turns together with its content, so the
 *   sheet stays 1:1 and unclipped. Sheets plotted at 90°/270° become upright;
 *   upright sheets end up sideways.
 * - `'upright'` (model space): content is fitted to the paper anyway, so only
 *   the paper turns and any plot rotation is dropped.
 *
 * `'default'` returns `spec` unchanged.
 */
export function acPdfOrientLayoutPlot(
  spec: AcPdfLayoutPlotSpec,
  orientation: AcPdfPageOrientation | undefined,
  content: 'rotate' | 'upright'
): AcPdfLayoutPlotSpec {
  if (orientation !== 'landscape' && orientation !== 'portrait') {
    return spec
  }
  const turn = pdfPageNeedsTurn(spec.widthMm, spec.heightMm, orientation)
  if (content === 'rotate' && !turn) {
    return spec
  }
  return {
    ...spec,
    widthMm: turn ? spec.heightMm : spec.widthMm,
    heightMm: turn ? spec.widthMm : spec.heightMm,
    rotation: content === 'upright' ? 0 : TURNED_ROTATION[spec.rotation]
  }
}

/** Plot rotation after a quarter turn of the page, upright where possible. */
const TURNED_ROTATION = { 0: 90, 90: 0, 180: 270, 270: 0 } as const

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
  const toDrawing =
    (spec.paperUnits === 'inch' ? 1 / 25.4 : 1) * (spec.plotScale ?? 1)
  const paperW = spec.widthMm * toDrawing
  const paperH = spec.heightMm * toDrawing
  if (spec.rotation === 90 || spec.rotation === 270) {
    return { width: paperH, height: paperW }
  }
  return { width: paperW, height: paperH }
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
