import * as THREE from 'three'

import type { AcExHtmlHostWorldToClip } from '@mlightcad/cad-html-core'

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

  it('projects a 3D world target through the column-major clip matrix', () => {
    const camera = new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 1000)
    camera.position.set(12, -24, 36)
    camera.lookAt(2, 3, 4)
    camera.updateProjectionMatrix()
    const matrix = new THREE.Matrix4()
    const worldToClip: [...AcExHtmlHostWorldToClip] = [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    ]

    acexHtmlWriteWorldToClip(camera, matrix, worldToClip)

    const clip = new THREE.Vector4(2, 3, 4, 1).applyMatrix4(
      new THREE.Matrix4().fromArray(worldToClip)
    )
    expect(clip.x / clip.w).toBeCloseTo(0)
    expect(clip.y / clip.w).toBeCloseTo(0)
    expect(worldToClip).toHaveLength(16)
  })
})
