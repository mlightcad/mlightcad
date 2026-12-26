import type { AcDbDatabase, AcGiFontMapping } from '@mlightcad/data-model'
import {
  type AcPdfExportOptions,
  type AcPdfGlyphProvider,
  type AcPdfTextFontResolver,
  exportDatabaseToPdf
} from '@mlightcad/pdf-renderer'

import {
  type AcExPdfExportOptions,
  acexPdfResolveExportOptions
} from './AcExPdfExportOptions.js'
import { acexPdfCreateGlyphProvider } from './AcExPdfGlyphProvider.js'

/** Axis-aligned WCS box used to frame a model-space page. */
export interface AcExPdfFitBox {
  min: { x: number; y: number }
  max: { x: number; y: number }
}

/**
 * Inputs for {@link acexPdfExportDatabase}: the user options plus the
 * host-provided services that differ between the browser and Node.
 */
export interface AcExPdfDatabaseExportOptions extends AcExPdfExportOptions {
  /** PDF document title. */
  title?: string
  /** Font name substitutions passed to the glyph engine. */
  fontMapping?: AcGiFontMapping
  /**
   * Host-provided WCS box for model-space **Display** framing (live view).
   * Only applied when {@link AcExPdfExportOptions.modelSpaceFit} is
   * `'display'`. Smart / Extents use the PDF drawable cluster / union (with
   * XCLIP-aware INSERT framing) so multi-sheet xrefs are not collapsed to a
   * single clip window by canvas smart-extents peeling.
   */
  displayBox?: AcExPdfFitBox
  /**
   * Explicit WCS window for model-space pages (headless / regression). Always
   * applied when set, including multi-layout exports from paper space.
   * Takes precedence over {@link AcExPdfDatabaseExportOptions.displayBox}.
   * Paper-space pages ignore this and keep layout plot framing.
   */
  fitBox?: AcExPdfFitBox
  /**
   * MTEXT/SHAPE glyph engine. Defaults to {@link acexPdfCreateGlyphProvider},
   * which requires an initialized `AcTrMTextRenderer`.
   */
  glyphProvider?: AcPdfGlyphProvider
  /**
   * Resolves embeddable font programs for {@link AcExPdfExportOptions.textMode}
   * `'text'`. Without it, every text paints as vector glyphs.
   */
  textFontResolver?: AcPdfTextFontResolver
}

/**
 * Reads AutoCAD layout plot flags that control lineweight output.
 *
 * Defaults match AutoCAD: plot object lineweights on, Scale Lineweights off.
 * Millimetres-per-DU follows the layout's paper units (inch → 25.4, mm → 1),
 * matching paper-space display — not INSUNITS.
 */
function acexPdfResolveLayoutLineweightFlags(db: AcDbDatabase): {
  printLineweights: boolean
  scaleLineweights: boolean
  mmPerDrawingUnit: number
} {
  const layoutDict = (
    db as {
      objects?: {
        layout?: {
          newIterator?: () => Iterable<{
            blockTableRecordId?: string
            printLineweights?: boolean
            scaleLineweights?: boolean
            plotPaperUnits?: number
          }>
        }
      }
    }
  ).objects?.layout
  if (!layoutDict?.newIterator) {
    return {
      printLineweights: true,
      scaleLineweights: false,
      mmPerDrawingUnit: 1
    }
  }
  const layouts = [...layoutDict.newIterator()]
  const currentId = db.currentSpaceId
  const layout =
    layouts.find(entry => entry.blockTableRecordId === currentId) ??
    layouts.find(
      entry =>
        entry.blockTableRecordId === db.tables.blockTable.modelSpace.objectId
    ) ??
    layouts[0]
  // AcDbPlotPaperUnits.kInches === 0 in ObjectARX / data-model.
  const inchPaper = layout?.plotPaperUnits === 0
  return {
    printLineweights: layout?.printLineweights !== false,
    scaleLineweights: !!layout?.scaleLineweights,
    mmPerDrawingUnit: inchPaper ? 25.4 : 1
  }
}

/**
 * Builds the low-level `pdf-renderer` options for a drawing.
 *
 * Object lineweights are plotted by default (AutoCAD "Plot object
 * lineweights"), independent of on-screen LWDISPLAY. Linetype scales come
 * from the database.
 *
 * @param db - Drawing to export
 * @param options - User options and host services
 * @returns Options for `exportDatabaseToPdf`
 */
export function acexPdfBuildRendererOptions(
  db: AcDbDatabase,
  options: AcExPdfDatabaseExportOptions = {}
): AcPdfExportOptions {
  const resolved = acexPdfResolveExportOptions(options)
  const hasExplicitFitBox = !!options.fitBox
  const fit = hasExplicitFitBox
    ? 'current'
    : resolved.modelSpaceFit === 'display'
      ? 'current'
      : resolved.modelSpaceFit === 'extents'
        ? 'extents'
        : 'smart'
  const { printLineweights, scaleLineweights, mmPerDrawingUnit } =
    acexPdfResolveLayoutLineweightFlags(db)
  const pdfOptions: AcPdfExportOptions = {
    title: options.title,
    ltscale: db.ltscale,
    celtscale: db.celtscale,
    showLineWeight: printLineweights,
    scaleLineweights,
    mmPerDrawingUnitForLineweight: mmPerDrawingUnit,
    fontMapping: options.fontMapping,
    background: 'none',
    fit,
    layouts: resolved.exportLayouts ? 'all' : 'current',
    exportEmptyLayouts: resolved.exportEmptyLayouts,
    glyphProvider: options.glyphProvider ?? acexPdfCreateGlyphProvider(),
    textMode: resolved.textMode,
    colorMode: resolved.colorMode,
    paperSpaceArea: resolved.paperSpaceArea,
    orientation: resolved.orientation
  }
  if (resolved.textMode === 'text' && options.textFontResolver) {
    pdfOptions.textFontResolver = options.textFontResolver
  }

  // Explicit headless window always frames model-space pages.
  if (options.fitBox) {
    pdfOptions.fitBox = options.fitBox
  } else if (options.displayBox && resolved.modelSpaceFit === 'display') {
    // Display framing only: Smart/Extents must use PDF drawable boxes so
    // keep-interior XCLIP INSERTs (framingBox) frame every visible sheet.
    // Canvas smart-extents can still peel a neighboring sheet when leaf boxes
    // dominate; headless export already proved the drawable path is correct.
    // Host framing must use coordinates from the space being framed.
    // When exporting all layouts from paper space, the active view box is in
    // paper WCS — applying that box to the model-space page would be wrong.
    const inModelSpace =
      db.currentSpaceId === db.tables.blockTable.modelSpace.objectId
    if (inModelSpace || !resolved.exportLayouts) {
      pdfOptions.fitBox = options.displayBox
    }
  }
  return pdfOptions
}

/**
 * Renders a drawing database to vector PDF bytes.
 *
 * Shared by the browser plugin (`cpdf` / `-cpdf`) and the headless
 * `cad-pdf-exporter`. Model-space framing: `'smart'` (default) clusters
 * drawable geometry, `'extents'` uses a true union, `'display'` uses
 * {@link AcExPdfDatabaseExportOptions.displayBox}. Paper-space pages use the
 * layout page-setup paper size when present and show the area chosen by
 * {@link AcExPdfExportOptions.paperSpaceArea}.
 *
 * @param db - Drawing to export
 * @param options - User options and host services
 * @returns PDF file bytes
 */
export async function acexPdfExportDatabase(
  db: AcDbDatabase,
  options: AcExPdfDatabaseExportOptions = {}
): Promise<Uint8Array> {
  // On-screen open defaults to showing no-plot layers; PDF must omit them
  // unless the caller opts in (AutoCAD plot semantics).
  const resolved = acexPdfResolveExportOptions(options)
  const host = db as unknown as { _drawNoPlotLayers: boolean }
  const previous = host._drawNoPlotLayers
  host._drawNoPlotLayers = resolved.drawNoPlotLayers
  try {
    return await exportDatabaseToPdf(
      db,
      acexPdfBuildRendererOptions(db, options)
    )
  } finally {
    host._drawNoPlotLayers = previous
  }
}
