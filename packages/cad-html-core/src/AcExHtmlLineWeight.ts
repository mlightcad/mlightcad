/**
 * How exported HTML treats authored entity lineweights.
 *
 * - `'show'` — always draw authored lineweights.
 * - `'hide'` — always draw hairlines.
 * - `'follow'` — use the drawing's current `LWDISPLAY` flag (default).
 */
export type AcExHtmlLineWeightMode = 'show' | 'hide' | 'follow'

/**
 * Normalizes an export lineweight mode. Omitted and unknown values are
 * `'follow'`.
 */
export function acexHtmlResolveLineWeightMode(
  mode: AcExHtmlLineWeightMode | undefined
): AcExHtmlLineWeightMode {
  if (mode === 'show' || mode === 'hide') return mode
  return 'follow'
}

/**
 * Resolves whether HTML export should draw authored lineweights.
 *
 * @param mode - Export option; omitted values follow `LWDISPLAY`.
 * @param drawingLwDisplay - Current drawing `LWDISPLAY` flag.
 */
export function acexHtmlResolveShowLineWeight(
  mode: AcExHtmlLineWeightMode | undefined,
  drawingLwDisplay: boolean
): boolean {
  const resolved = acexHtmlResolveLineWeightMode(mode)
  if (resolved === 'show') return true
  if (resolved === 'hide') return false
  return !!drawingLwDisplay
}
