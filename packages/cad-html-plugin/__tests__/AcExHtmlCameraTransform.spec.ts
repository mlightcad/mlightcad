import type { AcExHtmlHostWorldToClip } from '@mlightcad/cad-html-core'
import * as THREE from 'three'

import {
  ACEX_HTML_CAMERA_FRUSTUM,
  acexHtmlFitZoomForViewport,
  acexHtmlResolveCameraTransform,
  acexHtmlWriteWorldToClip
} from '../src/AcExHtmlCameraTransform'

describe('HTML host camera transform', () => {
  it.each([
    { width: 800, height: 600, centerX: 0, centerY: 0, zoom: 2 },
    { width: 1280, height: 720, centerX: 120, centerY: -80, zoom: 0.5 },
    { width: 600, height: 900, centerX: -3, centerY: 9, zoom: 4 }
  ])(
    'maps WCS points into CSS pixels for viewport %#',
    ({ width, height, centerX, centerY, zoom }) => {
      const halfHeight = ACEX_HTML_CAMERA_FRUSTUM
      const halfWidth = (width / height) * halfHeight
      const camera = new THREE.OrthographicCamera(
        -halfWidth,
        halfWidth,
        halfHeight,
        -halfHeight,
        0.1,
        1000
      )
      camera.position.set(centerX, centerY, 100)
      camera.lookAt(centerX, centerY, 0)
      camera.zoom = zoom
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld(true)

      const transform = acexHtmlResolveCameraTransform(camera, width, height)
      const [a, b, c, d, e, f] = transform.worldToCss
      const pixelsPerUnit = (height * zoom) / (2 * halfHeight)
      const point = { x: centerX + 10, y: centerY - 20 }

      expect(transform.pixelsPerUnit).toBeCloseTo(pixelsPerUnit)
      expect({
        x: a * point.x + c * point.y + e,
        y: b * point.x + d * point.y + f
      }).toEqual({
        x: expect.closeTo(width / 2 + 10 * pixelsPerUnit),
        y: expect.closeTo(height / 2 + 20 * pixelsPerUnit)
      })
    }
  )

  it('scales fit zoom by the fixed frustum and canvas height', () => {
    const width = 800
    const height = 600
    const spanX = 200
    const spanY = 100
    const margin = 0.75
    expect(
      acexHtmlFitZoomForViewport(width, height, spanX, spanY, margin)
    ).toBeCloseTo(
      Math.min(width / spanX, height / spanY) *
        margin *
        ((2 * ACEX_HTML_CAMERA_FRUSTUM) / height)
    )
  })

  it('rejects a zero-sized viewport', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
    expect(() => acexHtmlResolveCameraTransform(camera, 0, 600)).toThrow(
      'Camera transform requires a non-zero viewport'
    )
    expect(() => acexHtmlFitZoomForViewport(0, 600, 10, 10, 0.9)).toThrow(
      'Fit zoom requires a non-zero viewport'
    )
  })

  it('projects a 3D world target through the orthographic clip matrix', () => {
    const halfHeight = ACEX_HTML_CAMERA_FRUSTUM
    const halfWidth = (4 / 3) * halfHeight
    const camera = new THREE.OrthographicCamera(
      -halfWidth,
      halfWidth,
      halfHeight,
      -halfHeight,
      0.1,
      10000
    )
    const position = { x: 12, y: -24, z: 36 }
    const target = { x: 2, y: 3, z: 4 }
    camera.up.set(0, 0, 1)
    camera.position.set(position.x, position.y, position.z)
    camera.lookAt(target.x, target.y, target.z)
    camera.zoom = 1.75
    camera.updateProjectionMatrix()
    const matrix = new THREE.Matrix4()
    const worldToClip: [...AcExHtmlHostWorldToClip] = [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    ]

    acexHtmlWriteWorldToClip(camera, matrix, worldToClip)

    const clipMatrix = new THREE.Matrix4().fromArray(worldToClip)
    const targetClip = new THREE.Vector4(
      target.x,
      target.y,
      target.z,
      1
    ).applyMatrix4(clipMatrix)
    expect(targetClip.x / targetClip.w).toBeCloseTo(0)
    expect(targetClip.y / targetClip.w).toBeCloseTo(0)

    // THREE lookAt basis: z = eye-target, x = cross(up, z).
    const eyeAxis = new THREE.Vector3(
      position.x - target.x,
      position.y - target.y,
      position.z - target.z
    ).normalize()
    const up = new THREE.Vector3(0, 0, 1)
    const right = new THREE.Vector3().crossVectors(up, eyeAxis).normalize()
    const offsetDistance = halfWidth / camera.zoom
    const offset = new THREE.Vector3(
      target.x + right.x * offsetDistance,
      target.y + right.y * offsetDistance,
      target.z + right.z * offsetDistance
    )
    const offsetClip = new THREE.Vector4(
      offset.x,
      offset.y,
      offset.z,
      1
    ).applyMatrix4(clipMatrix)
    expect(offsetClip.x / offsetClip.w).toBeCloseTo(1)
    expect(offsetClip.y / offsetClip.w).toBeCloseTo(0)
    expect(worldToClip).toHaveLength(16)
    expect(worldToClip.every(Number.isFinite)).toBe(true)
  })
})
