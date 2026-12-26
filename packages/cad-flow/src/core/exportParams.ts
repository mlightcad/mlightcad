import type { AcApHtmlExportOptions } from '@mlightcad/cad-html-plugin'
import type {
  AcExPdfColorMode,
  AcExPdfExportOptions,
  AcExPdfModelSpaceFit,
  AcExPdfTextMode
} from '@mlightcad/cad-pdf-core'

/**
 * Composer parameter values, keyed by export option name. Every value is a
 * string because the parameter fields are `<select>` / `<input type="text">`.
 */
export type FlowExportParams = Record<string, string>

/** Mirrors `ACEX_MIN_CHUNK_SIZE_MIB` / `ACEX_MAX_CHUNK_SIZE_MIB`. */
const MIN_CHUNK_MIB = 1
const MAX_CHUNK_MIB = 64
const MIB = 1024 * 1024

/** Resolution multipliers offered by the to-png composer parameter. */
export type FlowPngResolution = 1 | 2

/**
 * Converts the composer's PNG `resolution` into the scale applied to the long
 * side of the live view. The raster convertor re-renders the scene at that
 * pixel size, so `2` yields real geometry/text detail instead of an upscaled
 * canvas bitmap.
 */
export function flowResolvePngScale(
  params: FlowExportParams
): FlowPngResolution {
  return params.resolution === '2' ? 2 : 1
}

/** Booleans are stored as the strings `'true'` / `'false'`. */
function bool(
  params: FlowExportParams,
  key: string,
  fallback: boolean
): boolean {
  const value = params[key]
  if (value === 'true') return true
  if (value === 'false') return false
  return fallback
}

/** Picks one of the allowed enum values, or the fallback. */
function oneOf<T extends string>(
  params: FlowExportParams,
  key: string,
  allowed: readonly T[],
  fallback: T
): T {
  const value = params[key]
  return allowed.includes(value as T) ? (value as T) : fallback
}

/**
 * Converts composer parameters into `cad-pdf-core` export options.
 *
 * `'display'` framing is deliberately not offered: it needs a `displayBox`
 * from a host view, which this headless export path does not supply.
 */
export function flowResolvePdfExportOptions(
  params: FlowExportParams
): Required<AcExPdfExportOptions> {
  const modelSpaceFit = oneOf<AcExPdfModelSpaceFit>(
    params,
    'modelSpaceFit',
    ['smart', 'extents'],
    'smart'
  )
  const textMode = oneOf<AcExPdfTextMode>(
    params,
    'textMode',
    ['text', 'vector'],
    'text'
  )
  const colorMode = oneOf<AcExPdfColorMode>(
    params,
    'colorMode',
    ['color', 'monochrome'],
    'color'
  )
  return {
    modelSpaceFit,
    exportLayouts: bool(params, 'exportLayouts', true),
    exportEmptyLayouts: bool(params, 'exportEmptyLayouts', false),
    textMode,
    colorMode,
    paperSpaceArea: 'layout',
    orientation: 'default',
    // Default false matches AutoCAD plot (omit Defpoints / no-plot layers).
    drawNoPlotLayers: bool(params, 'drawNoPlotLayers', false)
  }
}

/** Chunk size is entered in MiB in the UI; the core expects bytes. */
function chunkSizeBytes(params: FlowExportParams): number {
  const parsed = Number(params.maxChunkMiB)
  if (!Number.isFinite(parsed)) return 10 * MIB
  const clamped = Math.min(
    MAX_CHUNK_MIB,
    Math.max(MIN_CHUNK_MIB, Math.floor(parsed))
  )
  return clamped * MIB
}

/** Expiry is a day count or `'never'`; `'custom'` needs an absolute date. */
function expiryDays(params: FlowExportParams): 1 | 7 | 30 | 'never' {
  const value = params.expiryDays
  if (value === '1') return 1
  if (value === '7') return 7
  if (value === '30') return 30
  return 'never'
}

/**
 * Converts composer parameters into `cad-html-plugin` export options.
 *
 * Options that only apply to one packaging mode are still passed through;
 * `resolveAcApHtmlExportOptions` ignores them for the other mode.
 */
export function flowResolveHtmlExportOptions(
  params: FlowExportParams
): AcApHtmlExportOptions {
  const exportFormat = oneOf<'single' | 'multi'>(
    params,
    'exportFormat',
    ['single', 'multi'],
    'single'
  )
  const background = oneOf<'black' | 'white' | 'space'>(
    params,
    'background',
    ['black', 'white', 'space'],
    'black'
  )
  const initialView = oneOf<'fit' | 'current'>(
    params,
    'initialView',
    ['fit', 'current'],
    'fit'
  )
  const viewerMode = oneOf<'measure' | 'view'>(
    params,
    'viewerMode',
    ['measure', 'view'],
    'measure'
  )
  const password = params.password?.trim()
  return {
    exportFormat,
    exportInvisibleLayers: bool(params, 'exportInvisibleLayers', true),
    exportLayouts: bool(params, 'exportLayouts', true),
    exportEmptyLayouts: bool(params, 'exportEmptyLayouts', false),
    background,
    initialView,
    viewerMode,
    enable3DNavigation: bool(params, 'enable3DNavigation', false),
    expiryDays: expiryDays(params),
    ...(password ? { password } : {}),
    maxChunkBytes: chunkSizeBytes(params),
    compressChunks: bool(params, 'compressChunks', true)
  }
}
