import {
  ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
  actrCompositeViewportRenderTarget,
  actrEnsureViewportRenderTarget,
  actrPaperDrawOrderNdcZ,
  actrPatchMaterialForDrawOrderKey,
  actrRenderToViewportTarget
} from '@mlightcad/three-renderer'
import * as THREE from 'three'

/** Drawable built by the offline viewer from one snapshot batch. */
type AcExHtmlKeyedDrawable = THREE.Object3D & {
  geometry: THREE.BufferGeometry
  material: THREE.Material | THREE.Material[]
}

/**
 * Attaches snapshot draw-order keys to a viewer drawable and patches its
 * material with the live viewer's depth shift, so coplanar entities overlap in
 * the same order as in the editor while positions keep their real Z.
 *
 * Wide lines (`LineSegments2`) read one key per segment instance, taken from
 * the first vertex of each exported segment.
 *
 * @param object - Mesh, line or points object created for the batch.
 * @param drawOrderKeys - Per-vertex keys from the batch (v7), or `undefined`.
 * @returns `true` when keys were attached.
 */
export function acexHtmlApplyBatchDrawOrderKeys(
  object: AcExHtmlKeyedDrawable,
  drawOrderKeys: Float32Array | undefined
): boolean {
  if (!drawOrderKeys || drawOrderKeys.length === 0) {
    return false
  }
  const geometry = object.geometry
  const segmentStart = geometry.getAttribute('instanceStart')
  if (segmentStart) {
    const segmentCount = segmentStart.count
    if (drawOrderKeys.length < segmentCount * 2) {
      return false
    }
    const segmentKeys = new Float32Array(segmentCount)
    for (let i = 0; i < segmentCount; i++) {
      segmentKeys[i] = drawOrderKeys[i * 2]!
    }
    geometry.setAttribute(
      ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
      new THREE.InstancedBufferAttribute(segmentKeys, 1)
    )
  } else {
    const vertexCount = geometry.getAttribute('position')?.count ?? 0
    if (vertexCount === 0 || drawOrderKeys.length < vertexCount) {
      return false
    }
    geometry.setAttribute(
      ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
      new THREE.BufferAttribute(drawOrderKeys.subarray(0, vertexCount), 1)
    )
  }
  actrPatchMaterialForDrawOrderKey(object.material)
  return true
}

export {
  actrCompositeViewportRenderTarget as acexHtmlCompositeViewportRenderTarget,
  actrEnsureViewportRenderTarget as acexHtmlEnsureViewportRenderTarget,
  actrPaperDrawOrderNdcZ as acexHtmlPaperDrawOrderNdcZ,
  actrRenderToViewportTarget as acexHtmlRenderToViewportTarget
}
