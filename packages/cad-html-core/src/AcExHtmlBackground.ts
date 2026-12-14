import type { AcExHtmlLayoutSnapshot, AcExHtmlSnapshot } from './AcExHtmlSnapshotTypes.js'

/** Black canvas written into exported HTML (`0x000000`). */
export const ACEX_HTML_BACKGROUND_BLACK = 0x000000

/** White canvas written into exported HTML (`0xffffff`). */
export const ACEX_HTML_BACKGROUND_WHITE = 0xffffff

/**
 * Drawing background for an exported HTML file.
 *
 * - `'black'` (default) — every layout uses a black canvas.
 * - `'white'` — every layout uses a white canvas.
 * - `'space'` — model space is black and paper space is white, matching
 *   AutoCAD. The offline viewer changes the canvas when the layout changes.
 *   {@link AcExHtmlSnapshot.meta.background} is the initially active layout's color.
 */
export type AcExHtmlBackground = 'black' | 'white' | 'space'

/**
 * Normalizes an export background. Omitted and unknown values are `'black'`.
 */
export function acexHtmlResolveBackground(
  background: AcExHtmlBackground | undefined
): AcExHtmlBackground {
  if (background === 'white' || background === 'space') return background
  return 'black'
}

/**
 * Resolves a single-canvas background to a 24-bit RGB integer.
 * `'space'` is not a single color; pass {@link acexHtmlLayoutBackground} instead.
 */
export function acexHtmlBackgroundRgb(
  background: Exclude<AcExHtmlBackground, 'space'> | undefined
): number {
  return background === 'white'
    ? ACEX_HTML_BACKGROUND_WHITE
    : ACEX_HTML_BACKGROUND_BLACK
}

/**
 * Canvas color for one layout.
 *
 * `'space'` uses black in model space and white in paper space. Any other
 * mode uses `singleBackground` for every layout (older snapshots omit the mode).
 */
export function acexHtmlLayoutBackground(
  mode: AcExHtmlBackground | undefined,
  isModelSpace: boolean,
  singleBackground: number
): number {
  if (mode === 'space') {
    return isModelSpace
      ? ACEX_HTML_BACKGROUND_BLACK
      : ACEX_HTML_BACKGROUND_WHITE
  }
  return singleBackground >>> 0
}

/**
 * Luminance check matching the offline viewer's black/white background toggle.
 */
function isLightRgb(hex: number): boolean {
  const color = hex >>> 0
  const r = (color >> 16) & 0xff
  const g = (color >> 8) & 0xff
  const b = color & 0xff
  return (r * 299 + g * 587 + b * 114) / 1000 >= 128
}

/**
 * Flips near-black and near-white ink. Colored pixels are left alone.
 * Same thresholds as the offline viewer's background toggle.
 */
export function acexHtmlInvertNearBlackWhite(hex: number): number | null {
  const color = hex >>> 0
  const r = (color >> 16) & 0xff
  const g = (color >> 8) & 0xff
  const b = color & 0xff
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max - min > 16) return null
  if (max <= 40) return ACEX_HTML_BACKGROUND_WHITE
  if (min >= 215) return ACEX_HTML_BACKGROUND_BLACK
  return null
}

function invertColor(hex: number): number {
  return acexHtmlInvertNearBlackWhite(hex) ?? hex
}

/**
 * True when a packed RGB vertex-colour buffer contains any non-grayscale
 * sample. True-color meshes (e.g. shaded solids) mix chromatic colours with
 * near-black / near-white shading; those buffers must not be ink-flipped.
 */
export function acexHtmlVertexColorsContainChromatic(
  colors: Float32Array
): boolean {
  for (let i = 0; i + 2 < colors.length; i += 3) {
    const r = Math.round(Math.min(1, Math.max(0, colors[i]!)) * 255)
    const g = Math.round(Math.min(1, Math.max(0, colors[i + 1]!)) * 255)
    const b = Math.round(Math.min(1, Math.max(0, colors[i + 2]!)) * 255)
    if (Math.max(r, g, b) - Math.min(r, g, b) > 16) {
      return true
    }
  }
  return false
}

/**
 * Remaps near-black / near-white entries in a packed RGB vertex-colour buffer
 * (float 0–1, 3 components per vertex). Chromatic colours are left alone.
 *
 * Callers must only pass ink buffers (ACI-7 / foreground, or legacy
 * grayscale-only batches). True-color shade meshes keep near-black shading
 * that must not be flipped — gate with {@link acexHtmlShouldRemapBatchInk}
 * before calling. Vertex-colour materials keep a white tint; flipping that
 * tint would multiply every vertex to black.
 */
export function acexHtmlRemapVertexColorsBuffer(colors: Float32Array): void {
  for (let i = 0; i + 2 < colors.length; i += 3) {
    const r = Math.round(Math.min(1, Math.max(0, colors[i]!)) * 255)
    const g = Math.round(Math.min(1, Math.max(0, colors[i + 1]!)) * 255)
    const b = Math.round(Math.min(1, Math.max(0, colors[i + 2]!)) * 255)
    const next = acexHtmlInvertNearBlackWhite((r << 16) | (g << 8) | b)
    if (next == null) continue
    colors[i] = ((next >> 16) & 0xff) / 255
    colors[i + 1] = ((next >> 8) & 0xff) / 255
    colors[i + 2] = (next & 0xff) / 255
  }
}

/**
 * Whether canvas-ink remapping should touch this batch.
 *
 * - `isForeground === true` — always (ACI-7 / theme ink).
 * - `isForeground === false` — never (absolute / true-color geometry).
 * - omitted (legacy ACEX) — remap uniform colours; for vertex-colour buffers,
 *   only when the buffer is grayscale-only so true-color shading is preserved.
 */
export function acexHtmlShouldRemapBatchInk(batch: {
  isForeground?: boolean
  colors?: Float32Array
  texture?: unknown
}): boolean {
  if (batch.texture) return false
  if (batch.isForeground === true) return true
  if (batch.isForeground === false) return false
  if (batch.colors && batch.colors.length >= 3) {
    return !acexHtmlVertexColorsContainChromatic(batch.colors)
  }
  return true
}

function remapLayoutForeground(
  layout: AcExHtmlLayoutSnapshot,
  sourceBackground: number,
  targetBackground: number
): void {
  if (isLightRgb(sourceBackground) === isLightRgb(targetBackground)) return
  for (const batch of layout.lineBatches) {
    if (!acexHtmlShouldRemapBatchInk(batch)) continue
    if (batch.colors && batch.colors.length >= 3) {
      // Keep white tint; invert near B/W in the packed attribute.
      acexHtmlRemapVertexColorsBuffer(batch.colors)
      continue
    }
    batch.color = invertColor(batch.color)
  }
  for (const batch of layout.meshBatches) {
    if (!acexHtmlShouldRemapBatchInk(batch)) continue
    if (batch.colors && batch.colors.length >= 3) {
      acexHtmlRemapVertexColorsBuffer(batch.colors)
      continue
    }
    batch.color = invertColor(batch.color)
    const gradient = batch.gradientFill
    if (!gradient) continue
    gradient.startColor = invertColor(gradient.startColor)
    gradient.endColor = invertColor(gradient.endColor)
  }
}

/**
 * Points snapshot foreground ink at `targetBackground`.
 *
 * Geometry is captured against `sourceBackground` (the live canvas, which is
 * white when paper space is active). When the chosen canvas has the opposite
 * lightness, near-black and near-white batch colors are swapped so ACI 7 and
 * wipeouts stay visible. Image textures stay white so the raster is not tinted.
 */
export function acexHtmlRemapSnapshotForegroundForBackground(
  snapshot: AcExHtmlSnapshot,
  sourceBackground: number,
  targetBackground: number
): void {
  const target = targetBackground >>> 0
  snapshot.meta.background = target
  for (const layout of snapshot.layouts) {
    remapLayoutForeground(layout, sourceBackground, target)
  }
}

/**
 * Bakes {@link AcExHtmlBackground} into a snapshot.
 *
 * `'black'` and `'white'` remap every layout onto one canvas.
 * `'space'` remaps model layouts onto black and paper layouts onto white, and
 * stores the active layout's color in {@link AcExHtmlSnapshot.meta.background} so
 * the loading screen matches the first view.
 */
export function acexHtmlApplyBackground(
  snapshot: AcExHtmlSnapshot,
  sourceBackground: number,
  mode: AcExHtmlBackground
): void {
  const resolved = acexHtmlResolveBackground(mode)
  snapshot.meta.backgroundMode = resolved
  if (resolved === 'space') {
    for (const layout of snapshot.layouts) {
      remapLayoutForeground(
        layout,
        sourceBackground,
        acexHtmlLayoutBackground('space', layout.isModelSpace, 0)
      )
    }
    const active = snapshot.layouts.find(
      layout => layout.btrId === snapshot.activeLayoutBtrId
    )
    snapshot.meta.background = acexHtmlLayoutBackground(
      'space',
      active == null || active.isModelSpace,
      ACEX_HTML_BACKGROUND_BLACK
    )
    return
  }
  acexHtmlRemapSnapshotForegroundForBackground(
    snapshot,
    sourceBackground,
    acexHtmlBackgroundRgb(resolved)
  )
  snapshot.meta.backgroundMode = resolved
}
