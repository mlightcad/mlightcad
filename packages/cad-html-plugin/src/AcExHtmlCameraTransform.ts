import type { AcExHtmlHostWorldToClip } from '@mlightcad/cad-html-core'
import * as THREE from 'three'

export type AcExHtmlMutableWorldToClip = [...AcExHtmlHostWorldToClip]

/**
 * Half-height of the offline HTML viewer's fixed orthographic frustum.
 * Visible world height at zoom 1 is `2 * ACEX_HTML_CAMERA_FRUSTUM`.
 */
export const ACEX_HTML_CAMERA_FRUSTUM = 400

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

/**
 * Zoom that fits a world-space box into a CSS-pixel viewport for the fixed
 * HTML orthographic frustum (`±{@link ACEX_HTML_CAMERA_FRUSTUM}`).
 *
 * `margin` is the fraction of the viewport the box should fill (e.g. `0.9`).
 */
export function acexHtmlFitZoomForViewport(
  width: number,
  height: number,
  spanX: number,
  spanY: number,
  margin: number
): number {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new RangeError('Fit zoom requires a non-zero viewport')
  }
  if (
    !Number.isFinite(spanX) ||
    !Number.isFinite(spanY) ||
    spanX <= 0 ||
    spanY <= 0
  ) {
    throw new RangeError('Fit zoom requires a positive world span')
  }
  if (!Number.isFinite(margin) || margin <= 0) {
    throw new RangeError('Fit zoom requires a positive margin')
  }
  return (
    Math.min(width / spanX, height / spanY) *
    margin *
    ((2 * ACEX_HTML_CAMERA_FRUSTUM) / height)
  )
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

/** Writes a column-major world-to-clip matrix into a reusable tuple. */
export function acexHtmlWriteWorldToClip(
  camera: THREE.Camera,
  matrix: THREE.Matrix4,
  target: AcExHtmlMutableWorldToClip
): void {
  if (
    camera instanceof THREE.PerspectiveCamera ||
    camera instanceof THREE.OrthographicCamera
  ) {
    camera.updateProjectionMatrix()
  }
  camera.updateMatrixWorld(true)
  matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  for (let index = 0; index < 16; index += 1) {
    target[index] = matrix.elements[index]!
  }
}
