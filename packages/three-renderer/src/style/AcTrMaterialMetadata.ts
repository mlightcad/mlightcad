import * as THREE from 'three'

/**
 * Immutable ByLayer binding semantics carried with a cached material.
 *
 * These flags answer a specific question for each visual trait:
 * "Should this trait be inherited from the owning layer when the layer changes
 * or when a layer-0 block entity is remapped to an INSERT layer?"
 */
export interface AcTrByLayerBindingFlags {
  /** True when color is layer-bound and must follow layer color updates. */
  isByLayerColor: boolean
  /** True when linetype is layer-bound and must follow layer linetype updates. */
  isByLayerLineType: boolean
  /** True when lineweight is layer-bound and must follow layer lineweight updates. */
  isByLayerLineWeight: boolean
  /** True when transparency is layer-bound and must follow layer transparency updates. */
  isByLayerTransparency: boolean
}

/**
 * Canonical metadata attached to `THREE.Material.userData` by cad-viewer.
 *
 * `THREE.Material` supports arbitrary `userData`, so this interface defines the
 * strongly-typed contract used by style/material management logic.
 */
export interface AcTrMaterialMetadata extends AcTrByLayerBindingFlags {
  /** Effective layer name used to target layer-level style updates. */
  layer: string
  /** Internal cache key used by style managers for reverse lookup. */
  materialKey: string
  /** True when color follows foreground inversion rules (ACI 7 behavior). */
  isForeground: boolean
  /** True when fill should be repainted with current canvas background. */
  isBackgroundFill?: boolean
  /** True when the fill is an MTEXT background mask, whatever its colour. */
  isTextMask?: boolean
  /** Explicit render-order tier for the batch that owns this material. */
  drawOrder?: number
  /** Culling side used by fill materials. Present only when explicitly set. */
  side?: 'front' | 'back'
  /**
   * True when `isByLayerColor` reflects authored provenance rather than being
   * inferred from a colour that was already resolved against the layer table.
   *
   * Only set when `data-model` reported `isColorByLayer`. It lets consumers
   * distinguish "we know this colour is explicit" from "this colour looks
   * explicit but its provenance was lost", which need opposite handling for
   * layer-0 INSERT inheritance.
   */
  hasColorProvenance?: boolean
  /**
   * Pixel linewidth to use when LWDISPLAY is on in **model space**
   * ({@link LineMaterial} only). {@link applyShowLineWeight} restores this
   * value; when display is off the material uses hairline width `1` instead.
   */
  lineWeightPixels?: number
  /**
   * Absolute AutoCAD lineweight in millimetres. Used in paper space so
   * stroke width can track camera zoom (real-world units on the sheet).
   */
  lineWeightMm?: number
  /**
   * When true, linewidth ignores LWDISPLAY. Overlay markup uses this so
   * measurement / preview strokes stay at authored width. Complex linetype
   * strokes still request fat geometry, but they follow the toggle.
   */
  lockLineWeightDisplay?: boolean
  /**
   * When true, entity colour lives in a per-vertex `color` attribute and
   * `material.color` stays white. Solid fills / plain lines use this so many
   * true colours can share one batch material.
   */
  usesVertexColors?: boolean
  /** Shaded-mesh lighting model (`phong` / `gooch` / `gray`). */
  meshLighting?: 'phong' | 'gooch' | 'gray'
  /** True when the shaded mesh uses Realistic specular highlights. */
  meshSpecular?: boolean
}

/**
 * Partial metadata view used for legacy/foreign materials whose userData may be incomplete.
 */
export type AcTrMaterialMetadataPatch = Partial<AcTrMaterialMetadata>

/**
 * Common typed view for CAD renderer materials that carry metadata in `userData`.
 */
export type AcTrMaterial = THREE.Material & {
  userData: AcTrMaterialMetadataPatch
}

/**
 * Casts a THREE material into the CAD typed-material view.
 *
 * This does not mutate the material; it only narrows TypeScript types so
 * all metadata access goes through one shared contract.
 */
export function asAcTrMaterial(material: THREE.Material): AcTrMaterial {
  return material as AcTrMaterial
}

/**
 * Returns typed material metadata stored in `material.userData`.
 */
export function getMaterialMetadata(
  material: THREE.Material
): AcTrMaterialMetadataPatch {
  return asAcTrMaterial(material).userData
}

/**
 * True when any material is marked as a canvas-background fill
 * ({@link AcTrMaterialMetadata.isBackgroundFill}): wipeouts and MTEXT masks
 * in the drawing background colour.
 */
export function isBackgroundFillMaterial(
  material: THREE.Material | THREE.Material[] | null | undefined
): boolean {
  if (material == null) {
    return false
  }
  if (Array.isArray(material)) {
    return material.some(
      entry => getMaterialMetadata(entry).isBackgroundFill === true
    )
  }
  return getMaterialMetadata(material).isBackgroundFill === true
}

/**
 * True when any material is a mask: a canvas-background fill (wipeouts,
 * {@link isBackgroundFillMaterial}) or an MTEXT background mask of any colour
 * ({@link AcTrMaterialMetadata.isTextMask}).
 *
 * Selection, hover and compare display leave masks in their colour when
 * other geometry of the entity can carry the tint, as AutoCAD highlights only
 * the text of a masked MTEXT. Pure wipeouts still tint.
 */
export function actrIsMaskMaterial(
  material: THREE.Material | THREE.Material[] | null | undefined
): boolean {
  if (material == null) {
    return false
  }
  const isMask = (entry: THREE.Material) => {
    const { isBackgroundFill, isTextMask } = getMaterialMetadata(entry)
    return isBackgroundFill === true || isTextMask === true
  }
  return Array.isArray(material) ? material.some(isMask) : isMask(material)
}

/**
 * Merges metadata fields into `material.userData` with strong typing.
 */
export function setMaterialMetadata(
  material: THREE.Material,
  patch: AcTrMaterialMetadataPatch
): void {
  Object.assign(getMaterialMetadata(material), patch)
}

/**
 * Returns whether metadata indicates at least one ByLayer-bound trait.
 */
export function hasByLayerBinding(
  metadata: AcTrMaterialMetadataPatch
): boolean {
  return (
    metadata.isByLayerColor === true ||
    metadata.isByLayerLineType === true ||
    metadata.isByLayerLineWeight === true ||
    metadata.isByLayerTransparency === true
  )
}

/**
 * Returns whether a drawable material should follow live layer-table style updates.
 *
 * When {@link objectLayerName} is supplied, drawables remapped to another layer
 * (for example layer-0 INSERT inheritance) still participate in layer sync even
 * if cached metadata still references the source layer name.
 *
 * @param material - Drawable material whose metadata drives the decision.
 * @param layerName - Layer name targeted by the current sync pass.
 * @param objectLayerName - Optional runtime layer name on the drawable after INSERT remapping.
 * @returns True when the material should receive live layer-table style updates.
 */
export function followsLayerStyle(
  material: THREE.Material,
  layerName: string,
  objectLayerName?: string
): boolean {
  const metadata = getMaterialMetadata(material)

  if (metadata.layer !== layerName && objectLayerName !== layerName) {
    return false
  }
  if (metadata.isByLayerColor === true) {
    return true
  }
  if (metadata.isForeground === true) {
    return false
  }
  return hasByLayerBinding(metadata)
}
