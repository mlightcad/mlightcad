import type { CadSession } from '@mlightcad/cad-agent-core'

import { flowT } from '../i18n/index.js'
import { ensureDatabase } from '../viewer.js'
import { buildExcelSheets, type FlowExcelLayout } from './excelLayout.js'
import { downloadBytes } from './exporter.js'
import {
  type FlowExportParams,
  flowResolveHtmlExportOptions,
  flowResolvePdfExportOptions,
  flowResolvePngScale
} from './exportParams.js'
import type { FlowGenerationReporter } from './generation.js'
import { restoreDrawingFromImage } from './imageRestore.js'
import type { FlowResult } from './runner.js'
import { writeXlsx } from './xlsx.js'

/** One attached file as seen by the agent tools. */
export interface FlowAttachedFile {
  /** Panel tab id; also the identity of its open document in the viewer. */
  key: string
  file: File
  bytes: ArrayBuffer
  isImage: boolean
}

/** Browser download produced by a conversion or generation tool. */
export interface FlowExportOutput {
  fileName: string
  mediaType: string
  byteLength: number
  /** Set by the Excel exporter so the agent can report which layout it wrote. */
  layout?: FlowExcelLayout
}

function baseName(attached: FlowAttachedFile): string {
  return attached.file.name.replace(/\.[^.]+$/, '') || 'drawing'
}

/** Opens the attached CAD drawing before a tool needs its database. */
export async function flowPrepareDatabase(
  attached: FlowAttachedFile
): Promise<import('@mlightcad/data-model').AcDbDatabase | null> {
  if (attached.isImage) return null
  return ensureDatabase(attached.key, attached.file.name, attached.bytes)
}

async function exportPdf(
  attached: FlowAttachedFile,
  params: FlowExportParams
): Promise<FlowExportOutput> {
  const database = await flowPrepareDatabase(attached)
  if (!database) throw new Error('No CAD drawing is attached')
  const mod = await import('@mlightcad/cad-pdf-core')
  const options = flowResolvePdfExportOptions(params)
  const bytes = await mod.acexPdfExportDatabase(database as never, options)
  const fileName = `${baseName(attached)}.pdf`
  downloadBytes(bytes, fileName, 'application/pdf')
  return {
    fileName,
    mediaType: 'application/pdf',
    byteLength: bytes.byteLength
  }
}

async function exportHtml(
  attached: FlowAttachedFile,
  params: FlowExportParams
): Promise<FlowExportOutput> {
  await flowPrepareDatabase(attached)
  const mod = await import('@mlightcad/cad-html-plugin')
  const convertor = new mod.AcApHtmlConvertor()
  const options = flowResolveHtmlExportOptions(params)
  const exported = await convertor.exportToResult(baseName(attached), options)
  downloadBytes(exported.bytes, exported.fileName, exported.mediaType)
  return {
    fileName: exported.fileName,
    mediaType: exported.mediaType,
    byteLength: exported.bytes.byteLength
  }
}

async function exportPng(
  attached: FlowAttachedFile,
  params: FlowExportParams
): Promise<FlowExportOutput> {
  await flowPrepareDatabase(attached)
  const mod = await import('@mlightcad/cad-simple-viewer')
  const view = mod.AcApDocManager.instance.curView
  if (!view) throw new Error('The drawing view is not ready')
  // Offscreen render target: `resolution` multiplies the long side of the live
  // view while keeping its aspect, so 2x is a genuine re-render rather than a
  // blurry upscale of the canvas bitmap.
  const longSide =
    Math.max(view.width, view.height, 1) * flowResolvePngScale(params)
  const dataUrl = await new mod.AcApRasterImageConvertor(
    'png'
  ).captureToDataUrl(undefined, longSide)
  if (!dataUrl) throw new Error('The drawing could not be rasterized')
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const fileName = `${baseName(attached)}.png`
  downloadBytes(bytes, fileName, 'image/png')
  return { fileName, mediaType: 'image/png', byteLength: bytes.byteLength }
}

/**
 * Exports the attached drawing in one of the browser-supported formats.
 *
 * `params` carries the export options selected in the composer. They are
 * applied by the tool itself, not guessed by the model, so a selected option
 * always reaches the PDF / HTML core (or the PNG raster export's resolution).
 */
export async function flowExportDrawing(
  format: 'pdf' | 'html' | 'png',
  attached: FlowAttachedFile,
  params: FlowExportParams = {}
): Promise<FlowExportOutput> {
  switch (format) {
    case 'pdf':
      return exportPdf(attached, params)
    case 'html':
      return exportHtml(attached, params)
    case 'png':
      return exportPng(attached, params)
  }
}

/**
 * Downloads the latest extraction result as one Excel workbook (one sheet per
 * table). Called only when the user explicitly asks for Excel output.
 *
 * `layout: 'attribute-value'` transposes a single-row result into an
 * attribute/value pair per column; a multi-row result throws a descriptive
 * error before any download happens.
 */
export function flowExportExcel(
  result: FlowResult,
  attached: FlowAttachedFile | null,
  layout: FlowExcelLayout = 'table'
): FlowExportOutput {
  const sheets = buildExcelSheets(result, layout, {
    attribute: flowT('excelAttribute'),
    value: flowT('excelValue')
  })
  if (!sheets.length) throw new Error('There is no extraction result to export')
  const bytes = writeXlsx(sheets)
  const fileName = `${attached ? baseName(attached) : 'drawing'}.xlsx`
  const mediaType =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  downloadBytes(bytes, fileName, mediaType)
  return { fileName, mediaType, byteLength: bytes.byteLength, layout }
}

export interface FlowRestoreOutput {
  fileName: string
  dxfLength: number
  /** Final report from the image redraw agent (status / compare verdict). */
  report: string
  entityCount: number
}

/** Options for drawing the restored geometry into the live viewer. */
export interface FlowRestoreOptions {
  session?: CadSession
  /** Resolves a writable session at call time; overrides `session` when set. */
  resolveSession?: () => Promise<CadSession>
  onProgress?: FlowGenerationReporter
  /** Aborts the redraw agent loop and the drawing tools when Stop is pressed. */
  abortSignal?: AbortSignal
}

/** Rebuilds an editable DXF from the attached image and downloads it. */
export async function flowRestoreDrawing(
  attached: FlowAttachedFile,
  options: FlowRestoreOptions = {}
): Promise<FlowRestoreOutput> {
  if (!attached.isImage) throw new Error('Attach an image of the drawing first')
  const restored = await restoreDrawingFromImage(
    attached.file,
    attached.bytes,
    options
  )
  // A stop right at the end must not still download a DXF.
  if (options.abortSignal?.aborted) {
    const error = new Error('Aborted')
    error.name = 'AbortError'
    throw error
  }
  const fileName = `${baseName(attached)}.dxf`
  downloadBytes(
    new TextEncoder().encode(restored.dxf),
    fileName,
    'application/dxf;charset=utf-8'
  )
  return {
    fileName,
    dxfLength: restored.dxf.length,
    report: restored.report,
    entityCount: restored.entityCount
  }
}
