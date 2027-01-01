import type { AcApMeshVisualStyleKind } from '@mlightcad/cad-simple-viewer'

import { VISUAL_STYLE_PREVIEW_SVG_RAW } from '../../svg/visualStyle'
import { toSvgDataUri } from './hatchPatternPreview'

const previewDataUriCache = new Map<AcApMeshVisualStyleKind, string>()

/**
 * Data-URI thumbnail for the ribbon visual style gallery (`<img src>`).
 */
export function resolveVisualStylePreviewSvg(
  kind: AcApMeshVisualStyleKind
): string {
  const cached = previewDataUriCache.get(kind)
  if (cached) return cached
  const dataUri = toSvgDataUri(VISUAL_STYLE_PREVIEW_SVG_RAW[kind])
  previewDataUriCache.set(kind, dataUri)
  return dataUri
}
