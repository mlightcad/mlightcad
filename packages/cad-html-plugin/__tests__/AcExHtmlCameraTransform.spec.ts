import * as THREE from 'three'

import {
  ACEX_HTML_CAMERA_FRUSTUM,
  acexHtmlFitZoomForViewport,
  acexHtmlResolveCameraTransform
} from '../src/AcExHtmlCameraTransform'

describe('HTML host camera transform', () => {
  it('maps WCS points into CSS pixels using the actual orthographic camera', () => {
    const width = 800
    const height = 600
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
    camera.position.set(0, 0, 100)
    camera.lookAt(0, 0, 0)
    camera.zoom = 2
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)

    const transform = acexHtmlResolveCameraTransform(camera, width, height)
    const [a, b, c, d, e, f] = transform.worldToCss

    expect(transform.pixelsPerUnit).toBeCloseTo(1.5)
    expect({
      x: a * 10 + c * 20 + e,
      y: b * 10 + d * 20 + f
    }).toEqual({ x: expect.closeTo(415), y: expect.closeTo(270) })
  })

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
})
