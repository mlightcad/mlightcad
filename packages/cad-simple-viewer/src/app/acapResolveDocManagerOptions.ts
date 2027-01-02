import { layoutBackgroundColorFromRgb } from '../editor/global/AcEdUiColor.js'
import type { AcUiSimpleUiOptions } from '../ui/AcUiSimpleUiOptions.js'
import type { AcApDocManagerOptions } from './AcApDocManager.js'
import type { AcApOpenDatabaseOptions } from './AcApOpenDatabaseOptions.js'
import type { AcApOpenDocumentDefaultsResolver } from './AcApOpenFileDialog.js'
import {
  type AcApProfile,
  type AcApProfileBackground,
  type AcApProfileCommandSet,
  acapProfileCommandSet,
  acapResolveProfile
} from './AcApProfile.js'
import type { AcApSettings } from './AcApSettingManager.js'

/**
 * Result of merging a profile with host `createInstance` options.
 */
export interface AcApResolvedDocManagerOptions {
  /** Options passed to the DocManager constructor (profile field stripped). */
  options: AcApDocManagerOptions
  /** Resolved profile, if the host selected one. */
  profile?: AcApProfile
  /** Command registration set. `'all'` when no profile is selected. */
  commandSet: AcApProfileCommandSet
  /** Profile setting defaults (below host `configure` / `settings`). */
  profileSettings?: Partial<AcApSettings>
  /** Host `createInstance({ settings })` values. */
  hostSettings?: Partial<AcApSettings>
  /** Profile background, including clear alpha. */
  background?: AcApProfileBackground
  /** Profile open defaults applied under per-open options. */
  open?: Partial<AcApOpenDatabaseOptions>
}

/**
 * Merges a product profile with host {@link AcApDocManagerOptions}.
 *
 * When `profile` is omitted, host options are returned unchanged so existing
 * callers keep today's defaults.
 *
 * @param host - Options passed to {@link AcApDocManager.createInstance}.
 */
export function acapResolveDocManagerOptions(
  host: AcApDocManagerOptions = {}
): AcApResolvedDocManagerOptions {
  const profile = acapResolveProfile(host.profile)
  if (profile == null) {
    return {
      options: host,
      commandSet: 'all',
      hostSettings: host.settings
    }
  }

  const open = mergeOpenOptions(profile, host.openDocumentDefaults)
  const options: AcApDocManagerOptions = {
    ...profile.docManager,
    ...omitProfileOnlyFields(host),
    simpleUi: mergeSimpleUi(profile.docManager?.simpleUi, host.simpleUi),
    notificationCenter: mergeNotificationCenter(
      profile.docManager?.notificationCenter,
      host.notificationCenter
    ),
    openDocumentDefaults: mergeOpenDocumentDefaults(
      open,
      host.openDocumentDefaults
    ),
    settings: mergePlain(profile.settings, host.settings)
  }

  const background = mergePlain(profile.background, undefined)
  const profileSettings = mergeProfileSettings(profile, background)

  return {
    options,
    profile,
    commandSet: acapProfileCommandSet(profile),
    profileSettings,
    hostSettings: host.settings,
    background,
    open
  }
}

function omitProfileOnlyFields(
  host: AcApDocManagerOptions
): AcApDocManagerOptions {
  const { profile: _profile, settings: _settings, ...rest } = host
  return rest
}

function mergeProfileSettings(
  profile: AcApProfile,
  background: AcApProfileBackground | undefined
): Partial<AcApSettings> | undefined {
  const fromBackground: Partial<AcApSettings> = {}
  if (background?.paperExterior != null) {
    fromBackground.paperExteriorBackground = background.paperExterior
  }
  return mergePlain(profile.settings, fromBackground)
}

function mergeOpenOptions(
  profile: AcApProfile,
  hostDefaults: AcApOpenDocumentDefaultsResolver | undefined
): Partial<AcApOpenDatabaseOptions> | undefined {
  const fromBackground = backgroundSysVars(profile.background)
  const profileOpen = mergePlain(profile.open, fromBackground)
  if (hostDefaults != null && typeof hostDefaults !== 'function') {
    return mergeOpenOptionObjects(profileOpen, hostDefaults)
  }
  return profileOpen
}

function backgroundSysVars(
  background: AcApProfileBackground | undefined
): Partial<AcApOpenDatabaseOptions> | undefined {
  if (background == null) return undefined
  const sysVars: NonNullable<AcApOpenDatabaseOptions['sysVars']> = {}
  if (background.model != null) {
    sysVars.modelbkcolor = layoutBackgroundColorFromRgb(background.model)
  }
  if (background.paper != null) {
    sysVars.paperbkcolor = layoutBackgroundColorFromRgb(background.paper)
  }
  if (Object.keys(sysVars).length === 0) return undefined
  return { sysVars }
}

function mergeOpenDocumentDefaults(
  profileOpen: Partial<AcApOpenDatabaseOptions> | undefined,
  hostDefaults: AcApOpenDocumentDefaultsResolver | undefined
): AcApOpenDocumentDefaultsResolver | undefined {
  if (hostDefaults == null) return profileOpen
  if (typeof hostDefaults === 'function') return hostDefaults
  return mergeOpenOptionObjects(profileOpen, hostDefaults)
}

function mergeOpenOptionObjects(
  profileOpen: Partial<AcApOpenDatabaseOptions> | undefined,
  hostOpen: Partial<AcApOpenDatabaseOptions>
): AcApOpenDatabaseOptions {
  const merged = {
    ...profileOpen,
    ...hostOpen
  } as AcApOpenDatabaseOptions
  if (profileOpen?.sysVars != null || hostOpen.sysVars != null) {
    merged.sysVars = {
      ...profileOpen?.sysVars,
      ...hostOpen.sysVars
    }
  }
  return merged
}

function mergeSimpleUi(
  profile: boolean | AcUiSimpleUiOptions | undefined,
  host: boolean | AcUiSimpleUiOptions | undefined
): boolean | AcUiSimpleUiOptions | undefined {
  if (host === false || host === true) return host
  if (host == null) return profile
  if (profile == null || profile === true || profile === false) return host
  return mergePlain(profile, host)
}

function mergeNotificationCenter(
  profile: AcApDocManagerOptions['notificationCenter'],
  host: AcApDocManagerOptions['notificationCenter']
): AcApDocManagerOptions['notificationCenter'] {
  if (host === false || host === true) return host
  if (host == null) return profile
  if (profile == null || profile === true || profile === false) return host
  return { ...profile, ...host }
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
  if (value == null) return value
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
