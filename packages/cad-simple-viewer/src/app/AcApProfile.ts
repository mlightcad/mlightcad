import {
  ACGI_MODEL_SPACE_BACKGROUND,
  ACGI_PAPER_SPACE_BACKGROUND
} from '@mlightcad/data-model'

import { AcEdOpenMode } from '../editor/view/AcEdOpenMode.js'
import type { AcUiSimpleUiOptions } from '../ui/AcUiSimpleUiOptions.js'
import type { AcUiToolbarItemConfig } from '../ui/toolbar/types.js'
import type { AcApDocManagerOptions } from './AcApDocManager.js'
import type { AcApOpenDatabaseOptions } from './AcApOpenDatabaseOptions.js'
import { AcApOpenViewMode } from './AcApOpenDatabaseOptions.js'
import type { AcApSettings } from './AcApSettingManager.js'

/** Built-in product profile names. */
export type AcApProfileName = 'viewer' | 'gis' | 'editor'

/**
 * Command registration set selected by a profile.
 *
 * `'all'` and `'editor'` register every built-in command. `'viewer'` and
 * `'gis'` register the read-only viewing set (navigation, layers, measure,
 * find, export).
 */
export type AcApProfileCommandSet = 'viewer' | 'gis' | 'editor' | 'all'

/**
 * Layout and canvas background values bundled by a profile.
 *
 * RGB values are the reference colours used for ACI-7 foreground inversion.
 * `alpha` is the WebGL clear alpha (`0` keeps the canvas transparent so a
 * GIS basemap can show through).
 */
export interface AcApProfileBackground {
  /** Model-space reference / clear colour as packed `0xRRGGBB`. */
  model?: number
  /** Paper-space reference / clear colour as packed `0xRRGGBB`. */
  paper?: number
  /** Colour outside the paper sheet as packed `0xRRGGBB`. */
  paperExterior?: number
  /** WebGL clear alpha in `[0, 1]`. Defaults to `1` (opaque). */
  alpha?: number
}

/**
 * DocManager construction fields that a profile may preset.
 *
 * Deployment-only fields (`container`, size, workers, `baseUrl`, plugins)
 * stay on the host call.
 */
export type AcApProfileDocManagerOptions = Omit<
  AcApDocManagerOptions,
  | 'profile'
  | 'container'
  | 'width'
  | 'height'
  | 'busyIndicatorHost'
  | 'baseUrl'
  | 'webworkerFileUrls'
  | 'plugins'
>

/**
 * A named bundle of viewer configuration.
 *
 * Hosts pass a built-in name or a custom object to
 * {@link AcApDocManagerOptions.profile}, then override any field they
 * dislike on the same `createInstance` call.
 */
export interface AcApProfile {
  /** Optional display name for a custom profile. */
  name?: string
  /** Construction options applied under host `createInstance` fields. */
  docManager?: AcApProfileDocManagerOptions
  /** Default open options applied under host open / `openDocumentDefaults`. */
  open?: Partial<AcApOpenDatabaseOptions>
  /** Product setting defaults (below host `configure` and user prefs). */
  settings?: Partial<AcApSettings>
  /** Which built-in commands to register. */
  commands?: AcApProfileCommandSet
  /** Model / paper backgrounds and canvas clear alpha. */
  background?: AcApProfileBackground
}

const VIEWER_TOOLBAR_ITEMS: AcUiToolbarItemConfig[] = [
  { preset: 'select' },
  { preset: 'pan' },
  { preset: 'zoom' },
  { preset: 'find' },
  { preset: 'layer' },
  { preset: 'layout' },
  { preset: 'measure' },
  { type: 'separator', id: 'sep-settings' },
  { preset: 'settings' }
]

const GIS_TOOLBAR_ITEMS: AcUiToolbarItemConfig[] = [
  { preset: 'pan' },
  { preset: 'zoom' },
  { preset: 'layer' },
  { preset: 'find' },
  { preset: 'measure' },
  { type: 'separator', id: 'sep-settings' },
  { preset: 'settings' }
]

/**
 * Phone layouts ignore top-level `toolbar.items` and keep the built-in phone
 * set (including markup). Pin the same reduced items on `layouts.phone`.
 */
function withPhoneToolbarItems(
  simpleUi: AcUiSimpleUiOptions
): AcUiSimpleUiOptions {
  const items = simpleUi.toolbar?.items
  if (items == null) return simpleUi
  return {
    ...simpleUi,
    layouts: {
      ...simpleUi.layouts,
      phone: {
        ...simpleUi.layouts?.phone,
        toolbar: {
          ...simpleUi.layouts?.phone?.toolbar,
          items
        }
      }
    }
  }
}

const VIEWER_SIMPLE_UI: AcUiSimpleUiOptions = withPhoneToolbarItems({
  toolbar: { items: VIEWER_TOOLBAR_ITEMS }
})

const GIS_SIMPLE_UI: AcUiSimpleUiOptions = withPhoneToolbarItems({
  dockPanel: { enabled: true, defaultOpen: true },
  toolbar: { items: GIS_TOOLBAR_ITEMS }
})

/**
 * Commands allowed for the viewer / gis read-only sets.
 *
 * Names are stored uppercase. Sysvar commands are registered separately
 * and are not listed here.
 */
const VIEWER_COMMANDS = new Set(
  [
    'ABOUT',
    'CACHEFONT',
    'CLOSE',
    'COMMANDLINE',
    'COMMANDLINEHIDE',
    'BMPOUT',
    'CDXF',
    'JPGOUT',
    'PNGOUT',
    'ENTOUT',
    'HIDEOBJECTS',
    'UNISOLATEOBJECTS',
    '-LAYER',
    'LAYER',
    'LAYON',
    'LAYOFF',
    'LAYFRZ',
    'LAYTHW',
    'LAYISO',
    'LAYUNISO',
    'LAYERCLOSE',
    'LAYERP',
    'MEASUREDISTANCE',
    'MEASURECONTINUOUS',
    'MEASUREAREA',
    'MEASUREANGLE',
    'MEASUREARC',
    'MEASUREPOINT',
    'CLEARMEASUREMENTS',
    'MEASUREMENTVIS',
    'MEASUREMENTEXPORT',
    'MEASUREMENTIMPORT',
    'MEASUREMENTPANEL',
    'OPTIONS',
    'LOG',
    'OPEN',
    '3DORBIT',
    'PAN',
    'REGEN',
    'RIBBON',
    'RIBBONCLOSE',
    'SHORTCUTTOOLBAR',
    'SHORTCUTTOOLBARHIDE',
    'SELECT',
    'SWITCHBG',
    'READINGMODE',
    'UNDO',
    'REDO',
    'ZOOM',
    'VIEWRESTORE',
    'UCSICON',
    'FIND',
    'QSELECT',
    'PROPERTIES',
    'COUNTLIST',
    'MD',
    'MEM',
    'OPENPERF',
    'VIEW'
  ].map(name => name.toUpperCase())
)

const BUILTIN_PROFILES: Record<AcApProfileName, AcApProfile> = {
  viewer: {
    name: 'viewer',
    commands: 'viewer',
    docManager: {
      simpleUi: VIEWER_SIMPLE_UI
    },
    open: {
      mode: AcEdOpenMode.Read,
      textLoading: 'background',
      progressiveRendering: true,
      openViewMode: AcApOpenViewMode.Extents
    },
    settings: {
      isShowCommandLine: false,
      isShowRibbon: false,
      isShowEntityInfo: false,
      displayPaperBackground: false,
      paperExteriorBackground: ACGI_MODEL_SPACE_BACKGROUND
    },
    background: {
      model: ACGI_MODEL_SPACE_BACKGROUND,
      paper: ACGI_MODEL_SPACE_BACKGROUND,
      paperExterior: ACGI_MODEL_SPACE_BACKGROUND,
      alpha: 1
    }
  },
  gis: {
    name: 'gis',
    commands: 'gis',
    docManager: {
      simpleUi: GIS_SIMPLE_UI
    },
    open: {
      mode: AcEdOpenMode.Read,
      textLoading: 'background',
      progressiveRendering: true,
      openViewMode: AcApOpenViewMode.Extents
    },
    settings: {
      isShowCommandLine: false,
      isShowRibbon: false,
      isShowEntityInfo: true,
      displayPaperBackground: false,
      paperExteriorBackground: ACGI_PAPER_SPACE_BACKGROUND
    },
    background: {
      model: ACGI_PAPER_SPACE_BACKGROUND,
      paper: ACGI_PAPER_SPACE_BACKGROUND,
      paperExterior: ACGI_PAPER_SPACE_BACKGROUND,
      alpha: 0
    }
  },
  editor: {
    name: 'editor',
    commands: 'editor',
    docManager: {
      simpleUi: true
    },
    open: {
      mode: AcEdOpenMode.Write,
      textLoading: 'background'
    },
    settings: {
      isShowCommandLine: true,
      isShowRibbon: true
    },
    background: {
      model: ACGI_MODEL_SPACE_BACKGROUND,
      paper: ACGI_PAPER_SPACE_BACKGROUND,
      paperExterior: 0x8a8a8a,
      alpha: 1
    }
  }
}

/**
 * Returns whether `value` is a built-in profile name.
 *
 * @param value - Candidate name.
 */
export function acapIsProfileName(value: string): value is AcApProfileName {
  return value === 'viewer' || value === 'gis' || value === 'editor'
}

/**
 * Returns a clone of a built-in profile.
 *
 * @param name - Built-in profile name.
 * @throws If `name` is not a built-in profile.
 */
export function acapGetProfile(name: AcApProfileName): AcApProfile {
  const profile = BUILTIN_PROFILES[name]
  if (profile == null) {
    throw new Error(`Unknown CAD profile "${String(name)}"`)
  }
  return acapCloneProfile(profile)
}

/**
 * Resolves a profile name or object to a concrete profile.
 *
 * @param profile - Built-in name, custom object, or `undefined`.
 * @returns The resolved profile, or `undefined` when omitted.
 */
export function acapResolveProfile(
  profile?: AcApProfileName | AcApProfile
): AcApProfile | undefined {
  if (profile == null) return undefined
  if (typeof profile === 'string') {
    if (!acapIsProfileName(profile)) {
      throw new Error(`Unknown CAD profile "${profile}"`)
    }
    return acapGetProfile(profile)
  }
  return acapCloneProfile(profile)
}

/**
 * Deep-merges `override` onto `base`. Arrays and non-plain values from
 * `override` replace the base value.
 *
 * @param base - Profile used as the starting point.
 * @param override - Fields that win over `base`.
 */
export function acapMergeProfile(
  base: AcApProfile,
  override: Partial<AcApProfile>
): AcApProfile {
  return {
    name: override.name ?? base.name,
    docManager: mergePlain(base.docManager, override.docManager),
    open: mergePlain(base.open, override.open),
    settings: mergePlain(base.settings, override.settings),
    commands: override.commands ?? base.commands,
    background: mergePlain(base.background, override.background)
  }
}

/**
 * Returns whether a built-in command should be registered for `set`.
 *
 * @param set - Active command set. `'all'` and `'editor'` allow every command.
 * @param commandName - Global command name (case-insensitive).
 */
export function acapIsProfileCommandAllowed(
  set: AcApProfileCommandSet | undefined,
  commandName: string
): boolean {
  if (set == null || set === 'all' || set === 'editor') return true
  return VIEWER_COMMANDS.has(commandName.toUpperCase())
}

/**
 * Resolves the command set for a profile. Omitted profiles keep `'all'`.
 *
 * @param profile - Resolved profile, if any.
 */
export function acapProfileCommandSet(
  profile?: AcApProfile
): AcApProfileCommandSet {
  if (profile == null) return 'all'
  if (profile.commands != null) return profile.commands
  if (profile.name != null && acapIsProfileName(profile.name)) {
    return profile.name
  }
  return 'all'
}

function acapCloneProfile(profile: AcApProfile): AcApProfile {
  return {
    name: profile.name,
    docManager: clonePlain(profile.docManager),
    open: clonePlain(profile.open),
    settings: clonePlain(profile.settings),
    commands: profile.commands,
    background: clonePlain(profile.background)
  }
}

function clonePlain<T>(value: T | undefined): T | undefined {
  if (value == null) return undefined
  return mergePlain(undefined, value)
}

function mergePlain<T>(
  base: T | undefined,
  override: T | undefined
): T | undefined {
  if (override === undefined) return cloneValue(base)
  if (base === undefined) return cloneValue(override)
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return cloneValue(override)
  }
  const result: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue
    const current = result[key]
    if (isPlainObject(current) && isPlainObject(value)) {
      result[key] = mergePlain(current, value)
    } else {
      result[key] = cloneValue(value)
    }
  }
  return result as T
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(item => cloneValue(item)) as T
  if (isPlainObject(value)) {
    const result: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      result[key] = cloneValue(entry)
    }
    return result as T
  }
  return value
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value != null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  )
}
