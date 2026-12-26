import {
  ACAP_PAPER_EXTERIOR_BACKGROUND,
  AcApOpenViewMode,
  AcApSettingManager,
  AcEdOpenMode
} from '@mlightcad/cad-simple-viewer'
import {
  ACDB_DRAW_CIRCLE_SIDES_DRAFT,
  ACDB_DRAW_CIRCLE_SIDES_HIGH,
  ACDB_DRAW_CIRCLE_SIDES_STANDARD,
  ACGI_PAPER_SPACE_BACKGROUND
} from '@mlightcad/data-model'

/**
 * Host options applied when a drawing opens. Kept apart from
 * {@link AcApSettingManager} because they are demo props, not viewer settings.
 */
export const OPEN_PREFERENCES_STORAGE_KEY =
  'mlightcad.openPreferences.cad-viewer'

/** Default AutoCAD gray outside the paper sheet (`RGB(138,138,138)`). */
export const OPEN_PAPER_EXTERIOR_BACKGROUND = ACAP_PAPER_EXTERIOR_BACKGROUND

export interface OpenPreferences {
  mode: AcEdOpenMode
  openView: 'auto' | AcApOpenViewMode
  circleSides: number
  useMainThreadDraw: boolean
  drawNoPlotLayers: boolean
  progressiveRendering: boolean
  paperSpaceBackground: number
  displayPaperBackground: boolean
  paperExteriorBackground: number
  disableExport: boolean
  parsedModelCacheEnabled: boolean
  theme: 'light' | 'dark'
}

/** Values passed from the landing page into the viewer. */
export interface LandingOpenOptions {
  mode: AcEdOpenMode
  useMainThreadDraw: boolean
  drawNoPlotLayers: boolean
  progressiveRendering: boolean
  openViewMode: AcApOpenViewMode | undefined
  circleSides: number
  paperSpaceBackground: number
  displayPaperBackground: boolean
  paperExteriorBackground: number
  disableExport: boolean
  parsedModelCacheEnabled: boolean
  theme: 'light' | 'dark'
}

const CIRCLE_SIDES = new Set<number>([
  ACDB_DRAW_CIRCLE_SIDES_DRAFT,
  ACDB_DRAW_CIRCLE_SIDES_STANDARD,
  ACDB_DRAW_CIRCLE_SIDES_HIGH
])

const ACCESS_MODES = new Set<number>([
  AcEdOpenMode.Read,
  AcEdOpenMode.Review,
  AcEdOpenMode.Write
])

export function defaultOpenPreferences(): OpenPreferences {
  return {
    mode: AcEdOpenMode.Write,
    openView: 'auto',
    circleSides: ACDB_DRAW_CIRCLE_SIDES_DRAFT,
    useMainThreadDraw: true,
    drawNoPlotLayers: true,
    progressiveRendering: false,
    paperSpaceBackground: ACGI_PAPER_SPACE_BACKGROUND,
    displayPaperBackground: true,
    paperExteriorBackground: OPEN_PAPER_EXTERIOR_BACKGROUND,
    disableExport: false,
    parsedModelCacheEnabled: false,
    theme: 'dark'
  }
}

function readBool(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback
}

function readMode(value: unknown, fallback: AcEdOpenMode): AcEdOpenMode {
  return typeof value === 'number' && ACCESS_MODES.has(value)
    ? (value as AcEdOpenMode)
    : fallback
}

function readOpenView(
  value: unknown,
  fallback: OpenPreferences['openView']
): OpenPreferences['openView'] {
  if (
    value === 'auto' ||
    value === AcApOpenViewMode.Extents ||
    value === AcApOpenViewMode.Saved
  ) {
    return value
  }
  return fallback
}

function readCircleSides(value: unknown, fallback: number) {
  return typeof value === 'number' && CIRCLE_SIDES.has(value) ? value : fallback
}

function readRgb(value: unknown, fallback: number) {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 0xffffff
    ? value >>> 0
    : fallback
}

function readTheme(
  value: unknown,
  fallback: OpenPreferences['theme']
): OpenPreferences['theme'] {
  return value === 'light' || value === 'dark' ? value : fallback
}

export function readOpenPreferences(storage: Storage): OpenPreferences {
  const fallback = defaultOpenPreferences()
  try {
    const raw = storage.getItem(OPEN_PREFERENCES_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return fallback
    return {
      mode: readMode(parsed.mode, fallback.mode),
      openView: readOpenView(parsed.openView, fallback.openView),
      circleSides: readCircleSides(parsed.circleSides, fallback.circleSides),
      useMainThreadDraw: readBool(
        parsed.useMainThreadDraw,
        fallback.useMainThreadDraw
      ),
      drawNoPlotLayers: readBool(
        parsed.drawNoPlotLayers,
        fallback.drawNoPlotLayers
      ),
      progressiveRendering: readBool(
        parsed.progressiveRendering,
        fallback.progressiveRendering
      ),
      paperSpaceBackground: readRgb(
        parsed.paperSpaceBackground,
        fallback.paperSpaceBackground
      ),
      displayPaperBackground: readBool(
        parsed.displayPaperBackground,
        fallback.displayPaperBackground
      ),
      paperExteriorBackground: readRgb(
        parsed.paperExteriorBackground,
        fallback.paperExteriorBackground
      ),
      disableExport: readBool(parsed.disableExport, fallback.disableExport),
      parsedModelCacheEnabled: readBool(
        parsed.parsedModelCacheEnabled,
        fallback.parsedModelCacheEnabled
      ),
      theme: readTheme(parsed.theme, fallback.theme)
    }
  } catch {
    return fallback
  }
}

export function writeOpenPreferences(storage: Storage, value: OpenPreferences) {
  storage.setItem(OPEN_PREFERENCES_STORAGE_KEY, JSON.stringify(value))
}

/**
 * Seeds {@link AcApSettingManager} paper-background prefs from open options
 * so the next drawing open (and in-viewer Options) match the landing page.
 */
export function applyPaperBackgroundSettings(prefs: {
  displayPaperBackground: boolean
  paperExteriorBackground: number
}) {
  AcApSettingManager.instance.apply({
    displayPaperBackground: prefs.displayPaperBackground,
    paperExteriorBackground: prefs.paperExteriorBackground
  })
}

export function toLandingOpenOptions(
  prefs: OpenPreferences
): LandingOpenOptions {
  return {
    mode: prefs.mode,
    useMainThreadDraw: prefs.useMainThreadDraw,
    drawNoPlotLayers: prefs.drawNoPlotLayers,
    progressiveRendering: prefs.progressiveRendering,
    openViewMode: prefs.openView === 'auto' ? undefined : prefs.openView,
    circleSides: prefs.circleSides,
    paperSpaceBackground: prefs.paperSpaceBackground,
    displayPaperBackground: prefs.displayPaperBackground,
    paperExteriorBackground: prefs.paperExteriorBackground,
    disableExport: prefs.disableExport,
    parsedModelCacheEnabled: prefs.parsedModelCacheEnabled,
    theme: prefs.theme
  }
}
