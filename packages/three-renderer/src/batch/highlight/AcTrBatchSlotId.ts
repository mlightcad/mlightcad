import * as THREE from 'three'

/** Buffer attribute name storing the packed geometry slot id per vertex/instance. */
export const BATCH_SLOT_ID_ATTRIBUTE = 'slotId'

/**
 * Returns true when `geometry` is a Three.js instanced buffer geometry.
 *
 * Line2 batches (`LineSegmentsGeometry`) store one record per segment as an
 * instance. Per-slot attributes such as `slotId` must be an
 * {@link THREE.InstancedBufferAttribute} on those geometries or the shader
 * reads template-vertex values instead of per-segment ones.
 */
function isInstancedSlotIdGeometry(geometry: THREE.BufferGeometry) {
  if (
    (geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry ===
    true
  ) {
    return true
  }
  // LineSegmentsGeometry always has per-segment instanceStart, even when a
  // test double does not set `isInstancedBufferGeometry`.
  return geometry.hasAttribute('instanceStart')
}

/**
 * Allocates a per-slot float buffer of at least `capacity` entries.
 *
 * @param capacity - Minimum number of vertex or instance entries required.
 * @param instanced - When true, allocate an instanced attribute.
 * @returns The new attribute.
 */
function createSlotFloatAttribute(capacity: number, instanced: boolean) {
  if (instanced) {
    return new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1)
  }
  return new THREE.Float32BufferAttribute(capacity, 1)
}

/**
 * Ensures the batch geometry owns a per-slot float attribute named `name`
 * with at least `capacity` entries, preserving existing values on growth.
 *
 * Line2 (`LineSegmentsGeometry`) batches get an instanced attribute so each
 * segment reads its own value.
 *
 * @param geometry - Combined batch geometry receiving the attribute.
 * @param name - Attribute name (e.g. `slotId`, `drawOrderKey`).
 * @param capacity - Minimum number of vertex or instance entries required.
 * @returns The existing or newly allocated buffer attribute.
 */
export function ensureBatchSlotFloatAttribute(
  geometry: THREE.BufferGeometry,
  name: string,
  capacity: number
) {
  const instanced = isInstancedSlotIdGeometry(geometry)
  const existing = geometry.getAttribute(name) as
    | THREE.BufferAttribute
    | THREE.InstancedBufferAttribute
    | undefined
  if (existing) {
    if (existing.count >= capacity) {
      return existing
    }
    const next = createSlotFloatAttribute(capacity, instanced)
    ;(next.array as Float32Array).set(
      (existing.array as Float32Array).subarray(0, existing.count)
    )
    geometry.setAttribute(name, next)
    return next
  }

  const attribute = createSlotFloatAttribute(capacity, instanced)
  geometry.setAttribute(name, attribute)
  return attribute
}

/**
 * Writes one value across a contiguous vertex/instance range of a per-slot
 * float attribute, growing it when needed.
 *
 * @param geometry - Combined batch geometry whose attribute is updated.
 * @param name - Attribute name (e.g. `slotId`, `drawOrderKey`).
 * @param start - First vertex or instance index in the range.
 * @param count - Number of consecutive entries to write.
 * @param value - Value stored in each entry.
 */
export function writeBatchSlotFloatRange(
  geometry: THREE.BufferGeometry,
  name: string,
  start: number,
  count: number,
  value: number
) {
  if (count <= 0) {
    return
  }

  const attribute = ensureBatchSlotFloatAttribute(geometry, name, start + count)
  const array = attribute.array as Float32Array
  array.fill(value, start, start + count)
  attribute.addUpdateRange(start, count)
  attribute.needsUpdate = true
}

/**
 * Ensures the batch geometry owns a `slotId` float attribute with at least
 * `capacity` entries.
 *
 * @param geometry - Combined batch geometry receiving slot id attributes.
 * @param capacity - Minimum number of vertex or instance entries required.
 * @returns The existing or newly allocated `slotId` buffer attribute.
 */
export function ensureSlotIdAttribute(
  geometry: THREE.BufferGeometry,
  capacity: number
) {
  return ensureBatchSlotFloatAttribute(
    geometry,
    BATCH_SLOT_ID_ATTRIBUTE,
    capacity
  )
}

/**
 * Writes one slot id across a contiguous vertex/instance range.
 *
 * @param geometry - Combined batch geometry whose `slotId` attribute is updated.
 * @param start - First vertex or instance index in the range.
 * @param count - Number of consecutive entries to write.
 * @param slotId - Packed geometry slot id stored in each entry.
 */
export function writeSlotIdRange(
  geometry: THREE.BufferGeometry,
  start: number,
  count: number,
  slotId: number
) {
  writeBatchSlotFloatRange(
    geometry,
    BATCH_SLOT_ID_ATTRIBUTE,
    start,
    count,
    slotId
  )
}
