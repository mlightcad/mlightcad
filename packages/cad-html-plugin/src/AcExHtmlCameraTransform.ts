import * as THREE from 'three'

/** CSS-pixel transform for the active 2D orthographic camera. */
export interface AcExHtmlCameraTransform {
  pixelsPerUnit: number
  worldToCss: readonly [
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number
  ]
}

/** Resolves the active orthographic camera's WCS-to-CSS affine transform. */
export function acexHtmlResolveCameraTransform(
  camera: THREE.OrthographicCamera,
  width: number,
  height: number
): AcExHtmlCameraTransform {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new RangeError('Camera transform requires a non-zero viewport')
  }

  camera.updateMatrixWorld(true)
  const toCss = (x: number, y: number) => {
    const ndc = new THREE.Vector3(x, y, 0).project(camera)
    return {
      x: ((ndc.x + 1) / 2) * width,
      y: ((1 - ndc.y) / 2) * height
    }
  }
  const origin = toCss(0, 0)
  const unitX = toCss(1, 0)
  const unitY = toCss(0, 1)
  const a = unitX.x - origin.x
  const b = unitX.y - origin.y
  const c = unitY.x - origin.x
  const d = unitY.y - origin.y
  const worldToCss = [a, b, c, d, origin.x, origin.y] as const
  const pixelsPerUnit = Math.hypot(a, b)

  if (
    !worldToCss.every(Number.isFinite) ||
    !Number.isFinite(pixelsPerUnit) ||
    pixelsPerUnit <= 0
  ) {
    throw new Error('Could not resolve the camera transform')
  }

  return { pixelsPerUnit, worldToCss }
}
