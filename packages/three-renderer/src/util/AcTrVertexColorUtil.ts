import {
  acgiForegroundColorForBackground,
  acgiResolveSubEntityTraitsRgbFromBackground,
  type AcGiSubEntityTraits
} from '@mlightcad/data-model'
import * as THREE from 'three'

import {
  type AcTrMaterialMetadataPatch,
  getMaterialMetadata
} from '../style/AcTrMaterialMetadata.js'

/**
 * Per-geometry colour binding carried into batch slots so shared white
 * vertex-colour materials can still refresh ByLayer / ACI-7 independently.
 */
export interface AcTrVertexColorBinding {
  /** Authored ByLayer colour — follow layer-table / INSERT remaps. */
  isByLayerColor: boolean
  /** ACI-7 / theme-dependent colour — follow canvas background flips. */
  isForeground: boolean
}

const VERTEX_COLOR_BINDING_KEY = 'vertexColorBinding'

/**
 * True when the material expects a per-vertex `color` attribute instead of a
 * uniform `material.color` / `u_color`.
 */
export function actrMaterialUsesVertexColors(
  material: THREE.Material
): boolean {
  return getMaterialMetadata(material).usesVertexColors === true
}

/**
 * Builds a non-indexed RGB `color` attribute (float 0–1) for `vertexCount`
 * vertices, all filled with the same CAD display colour.
 */
export function actrCreateVertexColorAttribute(
  rgb: number,
  vertexCount: number
): THREE.BufferAttribute {
  const red = ((rgb >> 16) & 255) / 255
  const green = ((rgb >> 8) & 255) / 255
  const blue = (rgb & 255) / 255
  const colors = new Float32Array(vertexCount * 3)
  for (let i = 0, pos = 0; i < vertexCount; i++, pos += 3) {
    colors[pos] = red
    colors[pos + 1] = green
    colors[pos + 2] = blue
  }
  return new THREE.BufferAttribute(colors, 3)
}

/**
 * Writes RGB into an existing packed `color` attribute over a vertex range.
 *
 * Records the rewritten span for the GPU upload. Batches flag appended
 * slices with `addUpdateRange`; while any range is pending, three.js uploads
 * only those slices, so `needsUpdate` alone would leave rewritten ACI-7
 * colours on the CPU.
 */
export function actrFillVertexColorRange(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertexStart: number,
  vertexCount: number,
  rgb: number
): void {
  const red = ((rgb >> 16) & 255) / 255
  const green = ((rgb >> 8) & 255) / 255
  const blue = (rgb & 255) / 255
  const end = vertexStart + vertexCount
  for (let i = vertexStart; i < end; i++) {
    attribute.setXYZ(i, red, green, blue)
  }
  attribute.needsUpdate = true
  // Batches record appended slices with `addUpdateRange`. While any range is
  // pending, three.js uploads only those slices, so a colour rewrite that
  // sets `needsUpdate` alone never reaches the GPU. ACI-7 lines then keep
  // the paper-space black baked at pack time and vanish on the dark model
  // canvas until a later full upload (background toggle).
  if (attribute instanceof THREE.BufferAttribute) {
    attribute.addUpdateRange(
      vertexStart * attribute.itemSize,
      vertexCount * attribute.itemSize
    )
  } else {
    attribute.data.clearUpdateRanges()
    attribute.data.needsUpdate = true
  }
}

/**
 * Ensures `geometry` has a `color` attribute filled with `rgb`.
 */
export function actrApplyVertexColors(
  geometry: THREE.BufferGeometry,
  rgb: number
): void {
  const position = geometry.getAttribute('position')
  if (!position) {
    return
  }
  geometry.setAttribute(
    'color',
    actrCreateVertexColorAttribute(rgb, position.count)
  )
}

/**
 * Stores ByLayer / foreground binding on geometry for the batch append path.
 */
export function actrSetVertexColorBinding(
  target: { userData: Record<string, unknown> },
  binding: AcTrVertexColorBinding
): void {
  target.userData[VERTEX_COLOR_BINDING_KEY] = binding
}

/**
 * Reads binding previously stored by {@link actrSetVertexColorBinding}.
 */
export function actrGetVertexColorBinding(
  source: { userData?: Record<string, unknown> } | undefined
): AcTrVertexColorBinding | undefined {
  const value = source?.userData?.[VERTEX_COLOR_BINDING_KEY]
  if (
    value &&
    typeof value === 'object' &&
    'isByLayerColor' in value &&
    'isForeground' in value
  ) {
    return value as AcTrVertexColorBinding
  }
  return undefined
}

/**
 * Resolves the display RGB that should be written into vertex colours for
 * the given traits against the current canvas background.
 */
export function actrResolveVertexColorRgb(
  traits: AcGiSubEntityTraits,
  backgroundColor: number,
  layerColorRgb?: number
): number {
  if (traits.color.isForeground) {
    return acgiForegroundColorForBackground(backgroundColor)
  }
  if (traits.color.isByLayer && typeof layerColorRgb === 'number') {
    return layerColorRgb
  }
  return acgiResolveSubEntityTraitsRgbFromBackground(traits, backgroundColor)
}

/**
 * Builds slot binding flags from traits / material metadata after a
 * vertex-colour material has been resolved.
 */
export function actrResolveVertexColorBinding(
  traits: AcGiSubEntityTraits,
  material: THREE.Material
): AcTrVertexColorBinding {
  const metadata: AcTrMaterialMetadataPatch = getMaterialMetadata(material)
  const traitsWithProvenance = traits as AcGiSubEntityTraits & {
    isColorByLayer?: boolean
  }
  const isByLayerColor =
    metadata.isByLayerColor === true ||
    (traitsWithProvenance.isColorByLayer ?? traits.color.isByLayer) === true
  // Prefer the entity traits. Shared `vc_explicit` materials must not leak
  // an earlier ACI-7 creator's `isForeground` onto concrete ACI colours.
  const isForeground =
    traits.color.isForeground === true ||
    (isByLayerColor && metadata.isForeground === true)
  return { isByLayerColor, isForeground }
}

/**
 * Stamps vertex colours and binding metadata when `material` uses the
 * vertex-colour path; no-op otherwise.
 *
 * RGB always comes from {@link actrResolveVertexColorRgb} (traits), not from
 * shared material `isForeground` metadata — that flag is unsafe on
 * `vc_explicit` cache entries shared by ACI-7 and ACI-1 siblings.
 * ByLayer-on-ACI-7 still gets contrast colour when callers pass a
 * foreground-aware `layerColorRgb` or when traits themselves are foreground.
 */
export function actrStampGeometryVertexColors(
  geometry: THREE.BufferGeometry,
  traits: AcGiSubEntityTraits,
  material: THREE.Material,
  backgroundColor: number,
  layerColorRgb?: number
): void {
  if (!actrMaterialUsesVertexColors(material)) {
    return
  }
  const binding = actrResolveVertexColorBinding(traits, material)
  const rgb = binding.isForeground
    ? acgiForegroundColorForBackground(backgroundColor)
    : actrResolveVertexColorRgb(traits, backgroundColor, layerColorRgb)
  actrApplyVertexColors(geometry, rgb)
  actrSetVertexColorBinding(geometry, binding)
}
