import * as THREE from 'three'

import {
  ensureBatchSlotFloatAttribute,
  writeBatchSlotFloatRange
} from './highlight/index.js'

/**
 * Vertex/instance attribute carrying the draw-order key of a drawable.
 *
 * Keys come from the draw-order allocator: one step per entity, a micro step
 * per leaf, and a negative tier for hatch fills. Geometry keeps its real Z.
 * The patched vertex shader moves the depth of each vertex toward the camera
 * by its key, so later entities win depth ties against coplanar earlier ones
 * while the projected position stays where the geometry really is (also in
 * tilted views).
 */
export const ACTR_DRAW_ORDER_KEY_ATTRIBUTE = 'drawOrderKey'

const DRAW_ORDER_KEY_DECLARATION = `attribute float ${ACTR_DRAW_ORDER_KEY_ATTRIBUTE};`

// Same depth as translating the view-space position by `key` toward the
// camera (orthographic: z_clip = P[2][2] * z_view + P[3][2], w = 1).
const DRAW_ORDER_KEY_APPLY = `gl_Position.z += projectionMatrix[ 2 ][ 2 ] * ${ACTR_DRAW_ORDER_KEY_ATTRIBUTE} * gl_Position.w;`

/**
 * Chunks that run after `gl_Position` is final. The first one present in the
 * vertex shader is used as the insertion point.
 */
const DRAW_ORDER_KEY_ANCHORS = [
  '#include <logdepthbuf_vertex>',
  '#include <clipping_planes_vertex>',
  '#include <fog_vertex>'
]

const patchedMaterials = new WeakSet<THREE.Material>()
const drawOrderRendererObjects = new WeakSet<THREE.Object3D>()
const objectDrawOrderKeys = new WeakMap<THREE.Object3D, number>()
const objectShiftHookObjects = new WeakSet<THREE.Object3D>()

/**
 * Injects the draw-order key attribute and the depth shift into a vertex
 * shader source. Idempotent.
 *
 * @param source - Vertex shader source (Three.js chunk form or expanded).
 * @returns Patched source, or `source` unchanged when no `main` body exists.
 */
export function actrInjectDrawOrderKeyVertex(source: string): string {
  if (source.includes(DRAW_ORDER_KEY_DECLARATION)) {
    return source
  }

  let body: string
  const anchor = DRAW_ORDER_KEY_ANCHORS.find(chunk => source.includes(chunk))
  if (anchor) {
    body = source.replace(anchor, `${DRAW_ORDER_KEY_APPLY}\n${anchor}`)
  } else {
    const end = source.lastIndexOf('}')
    if (end < 0 || !source.includes('void main')) {
      return source
    }
    body = `${source.slice(0, end)}${DRAW_ORDER_KEY_APPLY}\n${source.slice(end)}`
  }

  if (body.includes('#include <common>')) {
    return body.replace(
      '#include <common>',
      `#include <common>\n${DRAW_ORDER_KEY_DECLARATION}`
    )
  }
  return `${DRAW_ORDER_KEY_DECLARATION}\n${body}`
}

/**
 * Makes geometries without a `drawOrderKey` attribute read `0`.
 *
 * Three.js only applies `defaultAttributeValues` to missing attributes, and
 * reads the property from any material type, not just `ShaderMaterial`.
 */
function setDrawOrderKeyDefaultValue(material: THREE.Material) {
  const target = material as THREE.Material & {
    defaultAttributeValues?: Record<string, number[]>
  }
  target.defaultAttributeValues = {
    ...(target.defaultAttributeValues ?? {}),
    [ACTR_DRAW_ORDER_KEY_ATTRIBUTE]: [0]
  }
}

/**
 * Patches a material so its vertex shader applies the per-vertex draw-order
 * key. Safe to call repeatedly and on materials shared with unkeyed objects
 * (jig previews, overlays), which read a key of `0` and keep plain depth.
 *
 * `RawShaderMaterial` is left untouched.
 *
 * @param material - One material or a material array.
 */
export function actrPatchMaterialForDrawOrderKey(
  material: THREE.Material | THREE.Material[]
): void {
  if (Array.isArray(material)) {
    for (const entry of material) {
      actrPatchMaterialForDrawOrderKey(entry)
    }
    return
  }
  if (!material || patchedMaterials.has(material)) {
    return
  }
  patchedMaterials.add(material)
  if ((material as THREE.RawShaderMaterial).isRawShaderMaterial) {
    return
  }

  setDrawOrderKeyDefaultValue(material)
  const shaderMaterial = material as THREE.ShaderMaterial
  if (shaderMaterial.isShaderMaterial) {
    const patched = actrInjectDrawOrderKeyVertex(shaderMaterial.vertexShader)
    if (patched !== shaderMaterial.vertexShader) {
      shaderMaterial.vertexShader = patched
      shaderMaterial.needsUpdate = true
    }
    return
  }

  const previousOnBeforeCompile = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    previousOnBeforeCompile.call(material, shader, renderer)
    shader.vertexShader = actrInjectDrawOrderKeyVertex(shader.vertexShader)
  }
  const previousCacheKey = material.customProgramCacheKey
  material.customProgramCacheKey = () =>
    `${previousCacheKey.call(material)}|drawOrderKey`
  material.needsUpdate = true
}

/**
 * Whether {@link actrPatchMaterialForDrawOrderKey} already ran on `material`.
 */
export function actrIsDrawOrderKeyMaterial(material: THREE.Material): boolean {
  return patchedMaterials.has(material)
}

/**
 * Patches the material of `object` right before each draw.
 *
 * Batch materials are swapped at runtime (layer rebinds, compare tint, back
 * side variants), so patching at creation time alone is not enough.
 *
 * @param object - Drawable whose geometry carries `drawOrderKey`.
 */
export function actrInstallDrawOrderKeyRenderer(object: THREE.Object3D): void {
  if (drawOrderRendererObjects.has(object)) {
    return
  }
  drawOrderRendererObjects.add(object)
  const previousOnBeforeRender = object.onBeforeRender
  object.onBeforeRender = (
    renderer,
    scene,
    camera,
    geometry,
    material,
    group
  ) => {
    previousOnBeforeRender.call(
      object,
      renderer,
      scene,
      camera,
      geometry,
      material,
      group
    )
    if (material) {
      actrPatchMaterialForDrawOrderKey(material)
    }
  }
}

/**
 * Ensures a batch geometry owns a per-slot `drawOrderKey` attribute with at
 * least `capacity` entries (instanced for `LineSegmentsGeometry`).
 *
 * @param geometry - Combined batch geometry.
 * @param capacity - Minimum number of vertex or segment entries.
 * @returns The `drawOrderKey` attribute.
 */
export function actrEnsureDrawOrderKeyAttribute(
  geometry: THREE.BufferGeometry,
  capacity: number
) {
  return ensureBatchSlotFloatAttribute(
    geometry,
    ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
    capacity
  )
}

/**
 * Writes one draw-order key across a vertex/segment range of a batch.
 *
 * @param geometry - Combined batch geometry.
 * @param start - First vertex or segment of the range.
 * @param count - Number of entries to write.
 * @param key - Draw-order key stored in each entry.
 */
export function actrWriteDrawOrderKeyRange(
  geometry: THREE.BufferGeometry,
  start: number,
  count: number,
  key: number
) {
  writeBatchSlotFloatRange(
    geometry,
    ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
    start,
    count,
    key
  )
}

/**
 * Draw-order key assigned to an unbatched object by
 * {@link actrSetObjectDrawOrderKey}, or `0`.
 */
export function actrGetObjectDrawOrderKey(object: THREE.Object3D): number {
  return objectDrawOrderKeys.get(object) ?? 0
}

/**
 * Assigns a draw-order key to an unbatched drawable subtree (IMAGE / OLE,
 * annotative and XCLIP'd entity shells).
 *
 * Their geometry is shared with block templates, so a per-vertex attribute is
 * not an option. Each renderable leaf instead moves toward the camera by
 * `key` for the duration of its own draw call, together with any material
 * clipping planes, and is restored right after. The move follows the view
 * axis, so the projected position never changes.
 *
 * @param object - Root of the unbatched subtree.
 * @param key - Draw-order key; `0` leaves the subtree at plain depth.
 */
export function actrSetObjectDrawOrderKey(
  object: THREE.Object3D,
  key: number
): void {
  objectDrawOrderKeys.set(object, key)
  object.traverse(node => {
    if (!('material' in node) || !(node as THREE.Mesh).material) {
      return
    }
    objectDrawOrderKeys.set(node, key)
    installObjectShiftHooks(node)
  })
}

const _viewAxis = /*@__PURE__*/ new THREE.Vector3()

interface ShiftState {
  x: number
  y: number
  z: number
  planes: THREE.Plane[] | null
  constants: number[]
}

function installObjectShiftHooks(node: THREE.Object3D) {
  if (objectShiftHookObjects.has(node)) {
    return
  }
  objectShiftHookObjects.add(node)
  let state: ShiftState | null = null
  const previousOnBeforeRender = node.onBeforeRender
  const previousOnAfterRender = node.onAfterRender

  node.onBeforeRender = (
    renderer,
    scene,
    camera,
    geometry,
    material,
    group
  ) => {
    previousOnBeforeRender.call(
      node,
      renderer,
      scene,
      camera,
      geometry,
      material,
      group
    )
    const key = objectDrawOrderKeys.get(node) ?? 0
    if (key === 0 || state) {
      return
    }
    // Camera +Z in world space points from the scene toward the viewer.
    _viewAxis.setFromMatrixColumn(camera.matrixWorld, 2).normalize()
    const dx = _viewAxis.x * key
    const dy = _viewAxis.y * key
    const dz = _viewAxis.z * key
    const elements = node.matrixWorld.elements
    const planes = material?.clippingPlanes?.length
      ? material.clippingPlanes
      : null
    state = {
      x: elements[12],
      y: elements[13],
      z: elements[14],
      planes,
      constants: planes ? planes.map(plane => plane.constant) : []
    }
    elements[12] += dx
    elements[13] += dy
    elements[14] += dz
    if (planes) {
      for (const plane of planes) {
        plane.constant -=
          plane.normal.x * dx + plane.normal.y * dy + plane.normal.z * dz
      }
    }
  }

  node.onAfterRender = (renderer, scene, camera, geometry, material, group) => {
    if (state) {
      const elements = node.matrixWorld.elements
      elements[12] = state.x
      elements[13] = state.y
      elements[14] = state.z
      if (state.planes) {
        for (let i = 0; i < state.planes.length; i++) {
          state.planes[i].constant = state.constants[i]
        }
      }
      state = null
    }
    previousOnAfterRender.call(
      node,
      renderer,
      scene,
      camera,
      geometry,
      material,
      group
    )
  }
}
