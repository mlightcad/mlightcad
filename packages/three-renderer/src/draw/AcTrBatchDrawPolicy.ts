import { AcGePoint3dLike } from '@mlightcad/data-model'
import * as THREE from 'three'

import type { AcTrDrawMode } from './AcTrDrawMode.js'

/**
 * World-coordinate magnitude above which {@link defaultBatchDrawPolicy} chooses
 * the unbatched draw path.
 *
 * The check uses the maximum absolute value among `x`, `y`, and `z` on the
 * representative point passed to the policy (see {@link isLargeWorldCoordinatePoint}).
 * Values at or above this threshold are treated as large enough that merging geometry
 * in {@link AcTrBatchedGroup} risks float precision loss or incorrect placement.
 */
export const RTE_REBASE_THRESHOLD = 1e6

/**
 * Coordinate context supplied by an {@link AcTrEntity} subclass when it delegates
 * a batch/unbatch decision to {@link AcTrBatchDrawPolicy}.
 *
 * Most entities provide either a single insertion {@link AcTrBatchDrawContext.position}
 * (MTEXT, SHAPE, POINT) or a geometry {@link AcTrBatchDrawContext.anchor} derived from
 * vertex data (lines, polygons). Policies typically evaluate `anchor ?? position`.
 *
 * @see AcTrEntity.resolveDrawMode
 * @see defaultBatchDrawPolicy
 */
export interface AcTrBatchDrawContext {
  /**
   * Primary world-space insertion or reference point for the entity.
   *
   * Used when the entity has one canonical location (for example MTEXT/SHAPE
   * insertion, or a POINT entity coordinate).
   */
  position?: AcGePoint3dLike

  /**
   * Representative world-space point for geometry that spans multiple vertices.
   *
   * Usually the axis-aligned bounding-box center of the entity geometry,
   * computed by {@link resolveAnchorFromBox}. Used by line-like entities and
   * hatches that do not have a single insertion point.
   */
  anchor?: AcGePoint3dLike
}

/**
 * Pluggable strategy that maps coordinate context to a {@link AcTrDrawMode}.
 *
 * Inject an implementation on {@link AcTrRenderContext.batchDrawPolicy} (via
 * {@link AcTrRenderer.batchDrawPolicy}) to customize when entities that delegate
 * when entities that delegate to the policy should merge in
 * {@link AcTrBatchedGroup} versus stay on the unbatched path.
 *
 * Entity types that must never batch (images, pattern hatches, …) should not rely
 * on this interface; they should return `'unbatch'` directly from
 * {@link AcTrEntity.resolveDrawMode}.
 *
 * @see defaultBatchDrawPolicy
 */
export interface AcTrBatchDrawPolicy {
  /**
   * Resolves the draw mode for one entity based on its coordinate context.
   *
   * @param context - Insertion point and/or geometry anchor supplied by the
   *   calling entity's {@link AcTrEntity.resolveDrawMode} implementation.
   * @returns `'batch'` to flatten and merge drawables, or `'unbatch'` to keep
   *   the entity's prepared hierarchy and mark drawables with `noBatch`.
   */
  resolveDrawMode(context: AcTrBatchDrawContext): AcTrDrawMode
}

/**
 * Returns whether a world-space point is large enough to prefer the unbatched path.
 *
 * A point is considered large when the maximum absolute component among `x`, `y`,
 * and `z` is greater than or equal to {@link RTE_REBASE_THRESHOLD}. Missing or
 * `undefined` input is treated as not large (returns `false`).
 *
 * @param position - World-space point to evaluate, typically an insertion point
 *   or geometry anchor from {@link AcTrBatchDrawContext}.
 * @returns `true` when the point exceeds the large-coordinate threshold.
 */
export function isLargeWorldCoordinatePoint(
  position?: AcGePoint3dLike
): boolean {
  if (position == null) {
    return false
  }

  return (
    Math.max(
      Math.abs(position.x),
      Math.abs(position.y),
      Math.abs(position.z ?? 0)
    ) >= RTE_REBASE_THRESHOLD
  )
}

/**
 * Smallest allowed per-axis offset between a batch origin and geometry rebased
 * into it.
 *
 * Rebasing keeps local coordinates small, but packed vertices are still stored
 * as float32, whose step grows with the local coordinate magnitude. Tiny
 * entities (short fillets, small symbol strokes) need a far tighter bound than
 * {@link RTE_REBASE_THRESHOLD}, which only guards against georeferenced
 * origins. See {@link resolveBatchOriginMergeOffset}.
 */
export const BATCH_ORIGIN_MIN_MERGE_OFFSET = 1024

/**
 * Allowed batch-origin offset, expressed as a multiple of the incoming
 * geometry's own extent.
 *
 * At this ratio the float32 quantization grid stays around 1/1000 of the
 * entity's own size — below one device pixel once the entity fills a screen
 * tile — so large entities (long polylines, site plans) still merge into one
 * batch while a small curve next to a far-away outlier gets its own batch.
 */
export const BATCH_ORIGIN_MERGE_OFFSET_EXTENT_RATIO = 8192

/**
 * Largest per-axis offset a batch origin may have from geometry of the given
 * extent before rebasing would visibly quantize that geometry.
 *
 * ## Why the extent matters
 *
 * A batch rebases every appended geometry into one shared float32 buffer, so a
 * vertex stored `d` units from the batch origin quantizes to a grid of about
 * `d * 2^-23`. Autodesk-style infinite entities are the pathological case:
 * `AcDbXline` / `AcDbRay` draw ±1e6 units locally, their bounding-box center
 * becomes the batch origin, and a 0.1-unit arc 5e5 units away lands on a
 * 0.03-unit grid — a visible staircase once zoomed in (`makeall-plus.dwg`
 * handles D0/D2/D6). Bounding the offset by the *incoming* geometry's own size
 * keeps that quantization proportional to the detail being drawn.
 *
 * @param extent - World-space largest axis of the geometry's bounding box.
 * @returns Maximum allowed per-axis offset, clamped to
 *   {@link RTE_REBASE_THRESHOLD}.
 */
export function resolveBatchOriginMergeOffset(extent?: number | null): number {
  if (extent == null || !Number.isFinite(extent)) {
    return BATCH_ORIGIN_MIN_MERGE_OFFSET
  }
  // A zero-extent geometry is a single vertex (POINT): there is no local
  // shape for float32 rebasing to destroy, only a position error that grows
  // with its distance from the origin — invisible at any zoom where a
  // drawing spanning that distance fits on screen.
  // Unmeasurable geometry reports `undefined` above and keeps the floor.
  if (extent <= 0) {
    return RTE_REBASE_THRESHOLD
  }
  return Math.min(
    RTE_REBASE_THRESHOLD,
    Math.max(
      BATCH_ORIGIN_MIN_MERGE_OFFSET,
      extent * BATCH_ORIGIN_MERGE_OFFSET_EXTENT_RATIO
    )
  )
}

/**
 * Geometry extent at or above which a drawable is treated as an infinite
 * construction entity rather than a finite one.
 *
 * `AcDbXline` and `AcDbRay` draw segments spanning ±1e6 units, so their extents
 * reach 5e5–2e6 depending on direction. A batch that contains one of them has
 * bounds millions of units wide, so it is never frustum-culled — and neither is
 * anything packed beside it. Such geometry therefore gets its own batch; see
 * {@link AcTrBatchedGroup}.
 */
export const BATCH_UNBOUNDED_GEOMETRY_EXTENT = RTE_REBASE_THRESHOLD / 2

/**
 * Returns whether a geometry extent marks an effectively infinite drawable.
 *
 * @param extent - World-space largest axis of the geometry's bounding box.
 * @returns `true` for geometry as large as {@link BATCH_UNBOUNDED_GEOMETRY_EXTENT}.
 */
export function isUnboundedBatchGeometry(extent?: number | null): boolean {
  return (
    extent != null &&
    Number.isFinite(extent) &&
    extent >= BATCH_UNBOUNDED_GEOMETRY_EXTENT
  )
}

/**
 * Returns the largest axis of a geometry's local bounding box.
 *
 * Positions are stored relative to their own origin, so this extent is the
 * geometry's true world size. Returns `0` for geometry whose vertices all
 * coincide (a POINT), and `undefined` when the extent cannot be measured —
 * empty geometry, a primitive without vertex attributes, or corrupt (NaN)
 * vertex data.
 *
 * @param geometry - Geometry about to be appended to a batch.
 */
export function batchGeometryExtent(
  geometry: THREE.BufferGeometry | undefined | null
): number | undefined {
  if (!geometry) {
    return undefined
  }
  // Wide lines (`LineSegmentsGeometry`) carry no `position` attribute; their
  // vertices live in `instanceStart` / `instanceEnd`. Measuring the attributes
  // directly keeps this independent of the primitive's own `computeBoundingBox`
  // and avoids THREE's NaN warning on the corrupt vertex data this codebase
  // deliberately tolerates downstream.
  const position = geometry.getAttribute('position')
  const start = geometry.getAttribute('instanceStart')
  const box = _extentBox
  if (geometry.boundingBox && isFiniteBox(geometry.boundingBox)) {
    box.copy(geometry.boundingBox)
  } else if (position && position.count > 0) {
    // Interleaved attributes expose `getX/getY/getZ`, which is all
    // `setFromBufferAttribute` uses (THREE's own wide-line code does the same).
    box.setFromBufferAttribute(position as unknown as THREE.BufferAttribute)
  } else if (start && start.count > 0) {
    box.setFromBufferAttribute(start as unknown as THREE.BufferAttribute)
    const end = geometry.getAttribute('instanceEnd')
    if (end) {
      box.union(
        _extentEndBox.setFromBufferAttribute(
          end as unknown as THREE.BufferAttribute
        )
      )
    }
  } else {
    return undefined
  }
  if (!isFiniteBox(box)) {
    return undefined
  }
  const size = box.getSize(_extentSize)
  return Math.max(size.x, size.y, size.z)
}

/**
 * Returns whether every corner of `box` is a finite coordinate.
 *
 * @internal
 */
function isFiniteBox(box: THREE.Box3): boolean {
  return (
    Number.isFinite(box.min.x) &&
    Number.isFinite(box.min.y) &&
    Number.isFinite(box.min.z) &&
    Number.isFinite(box.max.x) &&
    Number.isFinite(box.max.y) &&
    Number.isFinite(box.max.z)
  )
}

/** Scratch vector for {@link batchGeometryExtent}. */
const _extentSize = /*@__PURE__*/ new THREE.Vector3()
/** Scratch box for {@link batchGeometryExtent}. */
const _extentBox = /*@__PURE__*/ new THREE.Box3()
/** Scratch box for the end vertices of wide-line geometry. */
const _extentEndBox = /*@__PURE__*/ new THREE.Box3()

/**
 * Returns whether a world-space offset is too far from an established batch
 * origin to keep float32 vertex precision when rebasing into shared buffers.
 *
 * @param origin - World-space origin already assigned to a batch container.
 * @param worldOffset - World-space translation for the geometry being appended.
 * @param threshold - Maximum allowed per-axis delta; defaults to
 *   {@link RTE_REBASE_THRESHOLD}.
 */
/**
 * Maximum per-axis absolute delta between a batch origin and a world offset.
 */
export function batchOriginOffsetDistance(
  origin: THREE.Vector3,
  worldOffset: THREE.Vector3
): number {
  return Math.max(
    Math.abs(worldOffset.x - origin.x),
    Math.abs(worldOffset.y - origin.y),
    Math.abs(worldOffset.z - origin.z)
  )
}

export function exceedsBatchOriginOffset(
  origin: THREE.Vector3,
  worldOffset: THREE.Vector3,
  threshold = RTE_REBASE_THRESHOLD
): boolean {
  return batchOriginOffsetDistance(origin, worldOffset) >= threshold
}

/**
 * Returns whether geometry with the given world offset can be merged into a
 * batch that already has (or has not yet established) the supplied origin.
 *
 * Empty batches (`origin == null`) always accept the next geometry so it can
 * define the origin from its bounding-box center.
 *
 * @param origin - Batch origin, or `undefined` for an empty batch.
 * @param worldOffset - World-space translation of the incoming geometry.
 * @param maxOriginOffset - Maximum allowed per-axis delta. Callers pass
 *   {@link resolveBatchOriginMergeOffset} with the incoming geometry's extent so
 *   that small curves keep their precision when a batch already holds
 *   extreme-coordinate geometry (XLINE / RAY, georeferenced outliers).
 */
export function canMergeIntoBatchOrigin(
  origin: THREE.Vector3 | undefined,
  worldOffset: THREE.Vector3,
  maxOriginOffset = RTE_REBASE_THRESHOLD
): boolean {
  return (
    origin == null ||
    !exceedsBatchOriginOffset(origin, worldOffset, maxOriginOffset)
  )
}

/**
 * Computes a representative anchor point from a list of world-space vertices.
 *
 * The anchor is the center of the axis-aligned bounding box that contains all
 * input points. Empty input yields `undefined`, which causes coordinate-based
 * policies to fall back to `'batch'`.
 *
 * @param points - Vertex or control-point samples in drawing/world coordinates.
 * @returns Bounding-box center, or `undefined` when `points` is empty.
 */
export function resolveAnchorFromPoints(
  points: AcGePoint3dLike[]
): AcGePoint3dLike | undefined {
  if (points.length === 0) {
    return undefined
  }

  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity

  for (const point of points) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    minZ = Math.min(minZ, point.z ?? 0)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
    maxZ = Math.max(maxZ, point.z ?? 0)
  }

  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    z: (minZ + maxZ) / 2
  }
}

/**
 * Computes a representative anchor point from an axis-aligned bounding box.
 *
 * Empty boxes yield `undefined`, which causes coordinate-based policies to
 * fall back to `'batch'`.
 *
 * @param box - Entity WCS bounding box.
 * @returns Bounding-box center, or `undefined` when `box` is empty.
 */
export function resolveAnchorFromBox(
  box: THREE.Box3
): AcGePoint3dLike | undefined {
  if (box.isEmpty()) {
    return undefined
  }

  const center = box.getCenter(_resolveAnchorCenter)
  return {
    x: center.x,
    y: center.y,
    z: center.z
  }
}

/**
 * Batch-draw policy that always returns `'batch'`.
 *
 * Use when every policy-delegating entity should merge in
 * {@link AcTrBatchedGroup}, regardless of world coordinates. Entity types
 * that must never batch (images, pattern hatches, …) still return `'unbatch'`
 * from their own {@link AcTrEntity.resolveDrawMode}.
 */
export const alwaysBatchDrawPolicy: AcTrBatchDrawPolicy = {
  resolveDrawMode() {
    return 'batch'
  }
}

/**
 * Batch-draw policy that always returns `'unbatch'`.
 *
 * Use when every policy-delegating entity should stay on the unbatched draw
 * path. Entity types that must never batch behave the same; this policy only
 * affects coordinate-based delegates that would otherwise batch.
 */
export const alwaysUnbatchDrawPolicy: AcTrBatchDrawPolicy = {
  resolveDrawMode() {
    return 'unbatch'
  }
}

/**
 * Default batch-draw policy used by {@link AcTrEntity} when none is injected.
 *
 * Evaluates `context.anchor ?? context.position` with
 * {@link isLargeWorldCoordinatePoint}: large coordinates return `'unbatch'`,
 * otherwise `'batch'`. Entity-specific rules (always-unbatch images, pattern
 * hatches, …) are handled in each subclass's {@link AcTrEntity.resolveDrawMode},
 * not here.
 */
export const defaultBatchDrawPolicy: AcTrBatchDrawPolicy = {
  resolveDrawMode(context) {
    const anchor = context.anchor ?? context.position
    return isLargeWorldCoordinatePoint(anchor) ? 'unbatch' : 'batch'
  }
}

const _resolveAnchorCenter = /*@__PURE__*/ new THREE.Vector3()
