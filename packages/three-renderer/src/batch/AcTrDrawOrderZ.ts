/**
 * Process-wide draw-order Z allocator and per-entity band registry.
 *
 * Kept in its own module so mesh-glyph InstancedMesh flush can look up entity
 * Z without importing {@link AcTrBatchedGroup} (circular dependency).
 */

/** Allocates the next entity draw-order Z offset. */
export type AcTrDrawOrderZAllocator = () => number

/** Per-entity draw-order band (base Z + next leaf micro index). */
interface AcTrEntityDrawOrderBand {
  baseZ: number
  nextLeafMicro: number
}

let activeDrawOrderZAllocator: AcTrDrawOrderZAllocator = () => 0
/** Whether a view wired an allocator; without one every Z stays 0. */
let drawOrderZEnabled = false

/**
 * When {@link AcTrBatchedGroup.addEntity} is packing leaves, one allocator
 * tick is taken for the whole entity and leaves share that base plus a micro
 * offset. Keeps a WIPEOUT fill a full stride above a prior IMAGE's path-label
 * glyphs instead of only one micro-step (SwiftShader depth fights).
 *
 * Re-entering the band for the same objectId (linework-first split: IMAGE
 * frame committed now, path-label MTEXT deferred) reuses the original base Z
 * so a later WIPEOUT that packed in between still occludes the late text.
 */
let currentEntityObjectId: string | null = null
let currentEntityBaseZ: number | null = null
let currentEntityLeafMicro = 0

/** Micro-Z between leaves of one entity (mask under glyphs, fill under stroke). */
export const ACTR_ENTITY_LEAF_Z_MICRO = 1e-5

/**
 * Entity objectId → draw-order band from the matching addEntity call(s).
 *
 * Mesh-glyph InstancedMeshes are enqueued during `asyncDraw` (before packing)
 * and flushed after every entity is committed. Stashing the entity Z here lets
 * the flush apply the same band as the IMAGE frame so a later WIPEOUT still
 * occludes missing-image path labels under concurrent convert.
 */
const entityDrawOrderBands = new Map<string, AcTrEntityDrawOrderBand>()

/** Sets the process-wide draw-order Z allocator used when packing batches. */
export function actrSetDrawOrderZAllocator(
  allocator: AcTrDrawOrderZAllocator
): void {
  activeDrawOrderZAllocator = allocator
  drawOrderZEnabled = true
}

/** Restores the no-op allocator (Z stays 0). */
export function actrClearDrawOrderZAllocator(): void {
  activeDrawOrderZAllocator = () => 0
  drawOrderZEnabled = false
  actrClearEntityDrawOrderZRegistry()
}

/**
 * Drops per-entity band records (call when the scene / draw-order counter
 * resets so handle reuse across documents cannot inherit stale Z).
 */
export function actrClearEntityDrawOrderZRegistry(): void {
  currentEntityObjectId = null
  currentEntityBaseZ = null
  currentEntityLeafMicro = 0
  entityDrawOrderBands.clear()
}

/**
 * Next draw-order Z for linework-tier geometry (same counter as batch packing).
 *
 * Prefer {@link actrLookupEntityDrawOrderZ} for mesh-glyph InstancedMeshes so
 * they share the entity band recorded at addEntity. Returns `0` when no
 * allocator is wired.
 */
export function actrAllocateDrawOrderZ(): number {
  if (!drawOrderZEnabled) return 0
  return activeDrawOrderZAllocator()
}

/** Whether draw-order Z elevation is currently enabled. */
export function actrIsDrawOrderZEnabled(): boolean {
  return drawOrderZEnabled
}

/**
 * Starts an entity-level Z band.
 *
 * When `objectId` already has a band (second addEntity for the same entity —
 * e.g. deferred path-label half of an IMAGE after linework-first commit),
 * reuses that base Z and continues the leaf micro counter instead of taking
 * a new allocator tick.
 */
export function actrBeginEntityDrawOrderZ(objectId?: string): void {
  if (!drawOrderZEnabled) {
    currentEntityObjectId = null
    currentEntityBaseZ = null
    currentEntityLeafMicro = 0
    return
  }
  currentEntityObjectId = objectId || null
  if (objectId) {
    const existing = entityDrawOrderBands.get(objectId)
    if (existing) {
      currentEntityBaseZ = existing.baseZ
      currentEntityLeafMicro = existing.nextLeafMicro
      return
    }
  }
  currentEntityBaseZ = activeDrawOrderZAllocator()
  currentEntityLeafMicro = 0
}

/** Ends the current entity-level Z band and persists leaf progress. */
export function actrEndEntityDrawOrderZ(): void {
  if (
    drawOrderZEnabled &&
    currentEntityObjectId &&
    currentEntityBaseZ != null
  ) {
    entityDrawOrderBands.set(currentEntityObjectId, {
      baseZ: currentEntityBaseZ,
      nextLeafMicro: currentEntityLeafMicro
    })
  }
  currentEntityObjectId = null
  currentEntityBaseZ = null
  currentEntityLeafMicro = 0
}

/**
 * Records the active entity-band Z for `objectId` (call right after
 * {@link actrBeginEntityDrawOrderZ} inside addEntity).
 */
export function actrRegisterEntityDrawOrderZ(objectId: string): void {
  if (!drawOrderZEnabled || !objectId || currentEntityBaseZ == null) {
    return
  }
  const existing = entityDrawOrderBands.get(objectId)
  if (existing) {
    // Keep baseZ; leaf micro is updated on endEntity.
    return
  }
  entityDrawOrderBands.set(objectId, {
    baseZ: currentEntityBaseZ,
    nextLeafMicro: currentEntityLeafMicro
  })
}

/**
 * Entity-band Z registered for `objectId`, or `undefined` when unknown.
 *
 * Used when flushing mesh-glyph InstancedMeshes that were enqueued during
 * `asyncDraw` before addEntity ran.
 */
export function actrLookupEntityDrawOrderZ(
  objectId: string
): number | undefined {
  if (!objectId) return undefined
  return entityDrawOrderBands.get(objectId)?.baseZ
}

/**
 * Next leaf Z within the current entity band, or a fresh allocator tick when
 * not inside {@link actrBeginEntityDrawOrderZ}.
 */
export function actrNextDrawableDrawOrderZ(): number {
  if (!drawOrderZEnabled) return 0
  if (currentEntityBaseZ != null) {
    return (
      currentEntityBaseZ + currentEntityLeafMicro++ * ACTR_ENTITY_LEAF_Z_MICRO
    )
  }
  return activeDrawOrderZAllocator()
}
