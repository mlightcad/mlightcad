import * as THREE from 'three'

/**
 * Absolute WCS Z beyond this is treated as corrupt for depth fitting.
 * Matches {@link AcTrCamera.MAX_ABS_DEPTH_Z}: real CAD elevations stay well
 * below this, while some DWGs contribute a vertex at ~1e83.
 */
const MAX_ABS_FIT_Z = 1e8

/**
 * Absolute WCS XY beyond this is treated as corrupt for view fitting.
 *
 * Large-world drawings already sit near 1e9–2e9 (see triangle-mesh rebase
 * tests). Corrupt DWG vertices land near 1e20–1e83 and would otherwise
 * stretch ZOOM Extents until the drawing vanishes. Keep this cap above
 * legitimate georeferenced coordinates and below those outliers.
 */
const MAX_ABS_FIT_XY = 1e12

/**
 * True when `value` is a finite XY coordinate within {@link MAX_ABS_FIT_XY}.
 */
function isUsableFitXY(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= MAX_ABS_FIT_XY
}

/**
 * True when `value` is a finite Z within {@link MAX_ABS_FIT_Z}.
 */
function isUsableFitZ(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= MAX_ABS_FIT_Z
}

/**
 * Unions `box` into `target` for view fitting / layout extents.
 *
 * Corrupt DWG vertices can sit at ~1e83. Folding that Z into the aggregate
 * box makes camera depth fitting reject the whole range, leaving the default
 * ±500 band. Draw-order Z on large drawings then exceeds that band and the
 * canvas goes blank. The same vertices can sit at huge XY, so a slot with
 * unusable XY is skipped entirely; a slot with usable XY but unusable Z
 * still contributes XY so later usable slots (including draw-order
 * elevation) can grow the depth range.
 *
 * @param target - Aggregate box. May be empty.
 * @param box - Slot / drawable world bounds.
 */
export function actrUnionFitBoundingBox(
  target: THREE.Box3,
  box: THREE.Box3
): void {
  if (box.isEmpty()) return

  const usableXY =
    isUsableFitXY(box.min.x) &&
    isUsableFitXY(box.min.y) &&
    isUsableFitXY(box.max.x) &&
    isUsableFitXY(box.max.y)
  if (!usableXY) return

  const usableZ = isUsableFitZ(box.min.z) && isUsableFitZ(box.max.z)

  if (target.isEmpty()) {
    if (usableZ) {
      target.copy(box)
      return
    }
    // Seed XY only. Z=0 is a placeholder until a usable slot arrives; a
    // later union with real / draw-order Z expands the band as usual.
    target.min.set(box.min.x, box.min.y, 0)
    target.max.set(box.max.x, box.max.y, 0)
    return
  }

  target.min.x = Math.min(target.min.x, box.min.x)
  target.min.y = Math.min(target.min.y, box.min.y)
  target.max.x = Math.max(target.max.x, box.max.x)
  target.max.y = Math.max(target.max.y, box.max.y)
  if (!usableZ) return

  target.min.z = Math.min(target.min.z, box.min.z)
  target.max.z = Math.max(target.max.z, box.max.z)
}
