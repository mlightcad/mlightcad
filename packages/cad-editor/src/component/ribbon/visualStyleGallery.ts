import {
  ACAP_MESH_VISUAL_STYLE_PRESETS,
  type AcApMeshVisualStyleKind
} from '@mlightcad/cad-simple-viewer'
import type { RibbonGalleryCategoryModel } from '@mlightcad/ribbon'

/** Display order aligned with SHADEMODE keywords and AutoCAD style galleries. */
export const VISUAL_STYLE_GALLERY_ORDER: AcApMeshVisualStyleKind[] = [
  '2dWireframe',
  'Wireframe',
  'Conceptual',
  'Realistic',
  'Shaded',
  'ShadedWithEdges',
  'ShadesOfGray',
  'Gouraud'
]

const GALLERY_KINDS = new Set<string>(
  Object.keys(ACAP_MESH_VISUAL_STYLE_PRESETS)
)

/** Ribbon item id for one visual style gallery entry. */
export function visualStyleGalleryItemId(kind: AcApMeshVisualStyleKind) {
  return `visual-style:${kind}`
}

/** Parses a gallery item id into a mesh visual style kind, when valid. */
export function parseVisualStyleGalleryItemId(
  itemId: string
): AcApMeshVisualStyleKind | undefined {
  const prefix = 'visual-style:'
  if (!itemId.startsWith(prefix)) return undefined
  const kind = itemId.slice(prefix.length)
  if (!GALLERY_KINDS.has(kind)) return undefined
  return kind as AcApMeshVisualStyleKind
}

/**
 * Builds ribbon gallery categories for viewport visual styles (SHADEMODE).
 */
export function buildVisualStyleGalleryCategories(
  title: string,
  labelForKind: (kind: AcApMeshVisualStyleKind) => string,
  previewSvgForKind: (kind: AcApMeshVisualStyleKind) => string
): RibbonGalleryCategoryModel[] {
  return [
    {
      id: 'visual-styles',
      title,
      items: VISUAL_STYLE_GALLERY_ORDER.map(kind => ({
        id: visualStyleGalleryItemId(kind),
        label: labelForKind(kind),
        previewSvg: previewSvgForKind(kind)
      }))
    }
  ]
}
