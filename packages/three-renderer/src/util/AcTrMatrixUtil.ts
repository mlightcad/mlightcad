import { AcGeMatrix3d } from '@mlightcad/data-model'
import * as THREE from 'three'

/** Part of the area left in plan, below which a fill counts as vertical. */
const VERTICAL_TOLERANCE = 1e-6

/** Slope of an axis, below which it counts as horizontal. */
const PLANE_TOLERANCE = 1e-9

/**
 * Util class for Threejs Matrix
 * @internal
 */
export class AcTrMatrixUtil {
  static createMatrix4(matrix: AcGeMatrix3d) {
    const elements = matrix.elements
    return new THREE.Matrix4(
      elements[0],
      elements[4],
      elements[8],
      elements[12],
      elements[1],
      elements[5],
      elements[9],
      elements[13],
      elements[2],
      elements[6],
      elements[10],
      elements[14],
      elements[3],
      elements[7],
      elements[11],
      elements[15]
    )
  }

  /**
   * Whether a flat fill placed by this matrix shows its back in plan view, so
   * that `FrontSide` culling would discard it.
   *
   * Only the XY part of the matrix counts. The normal 0,0,-1 turns a fill over
   * with a positive determinant, and a negative Z scale makes the determinant
   * negative without turning it over. A vertical fill has no area in plan, and
   * the sign of what is left is a rounding error, so the determinant decides.
   */
  static isTurnedOver(matrix: THREE.Matrix4) {
    const [x1, y1, z1, , x2, y2, z2] = matrix.elements
    const planArea = x1 * y2 - y1 * x2
    const area = Math.hypot(y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, planArea)
    if (Math.abs(planArea) <= area * VERTICAL_TOLERANCE) {
      return matrix.determinant() < 0
    }
    return planArea < 0
  }

  /**
   * Whether drawables placed by this matrix stay in the XY plane of the owner
   * and keep their upper side up. Mirroring within the plane is allowed.
   */
  static isInPlane(matrix: THREE.Matrix4) {
    const [x1, y1, z1, , x2, y2, z2, , , , z3] = matrix.elements
    return (
      z3 > 0 &&
      Math.abs(z1) <= Math.hypot(x1, y1) * PLANE_TOLERANCE &&
      Math.abs(z2) <= Math.hypot(x2, y2) * PLANE_TOLERANCE
    )
  }
}
