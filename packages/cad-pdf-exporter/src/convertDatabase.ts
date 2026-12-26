import {
  acexPdfExportDatabase,
  acexPdfResolveExportOptions
} from '@mlightcad/cad-pdf-core'
import type { AcDbDatabase } from '@mlightcad/data-model'

import type { AcPdfExporterOptions } from './exportOptions.js'
import {
  createNodeTextFontResolver,
  preloadDrawingFonts,
  setupExportTextRendering
} from './nodeFontLoader.js'
import { withWorkingDatabase } from './withWorkingDatabase.js'

/**
 * Converts an open database into PDF bytes without a browser or
 * `cad-simple-viewer`.
 *
 * Sets up main-thread text rendering with a Node font loader, preloads the
 * drawing's text-style fonts, then renders through `@mlightcad/cad-pdf-core`.
 * Non-plottable layers are omitted by default via
 * {@link acexPdfExportDatabase} (`drawNoPlotLayers: false`).
 *
 * @param database - Drawing to export
 * @param options - Export options
 * @returns PDF file bytes
 */
export async function convertDatabaseToPdf(
  database: AcDbDatabase,
  options: AcPdfExporterOptions = {}
): Promise<Uint8Array> {
  // Default false: AutoCAD plot (omit no-plot layers). Pass true for
  // on-screen / HTML-style extras. Applied inside acexPdfExportDatabase.
  const drawNoPlotLayers = options.drawNoPlotLayers === true
  return withWorkingDatabase(database, async () => {
    const resolved = acexPdfResolveExportOptions({
      modelSpaceFit: options.modelSpaceFit,
      exportLayouts: options.exportLayouts,
      exportEmptyLayouts: options.exportEmptyLayouts,
      textMode: options.textMode,
      colorMode: options.colorMode,
      paperSpaceArea: options.paperSpaceArea,
      orientation: options.orientation,
      drawNoPlotLayers
    })

    const tFonts = performance.now()
    const library = await setupExportTextRendering({
      fontsDir: options.fontsDir,
      fontsUrl: options.fontsUrl
    })
    await preloadDrawingFonts(database)
    const fontsMs = performance.now() - tFonts

    const tRender = performance.now()
    const bytes = await acexPdfExportDatabase(database, {
      ...resolved,
      // Headless has no live view: coerce Display → smart unless an
      // explicit fitBox frames model space.
      modelSpaceFit: options.fitBox
        ? 'smart'
        : resolved.modelSpaceFit === 'display'
          ? 'smart'
          : resolved.modelSpaceFit,
      fitBox: options.fitBox,
      title: options.title,
      fontMapping: options.fontMapping,
      textFontResolver:
        resolved.textMode === 'text'
          ? createNodeTextFontResolver(library)
          : undefined
    })
    const renderMs = performance.now() - tRender

    console.info(
      `[cad-pdf-exporter] convert timings: fonts=${fontsMs.toFixed(0)}ms render=${renderMs.toFixed(0)}ms (textMode=${resolved.textMode}, colorMode=${resolved.colorMode})`
    )
    return bytes
  })
}
