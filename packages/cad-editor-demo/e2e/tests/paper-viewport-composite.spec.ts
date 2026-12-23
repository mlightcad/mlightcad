import { expect, test } from '@playwright/test'

type Rgb = [number, number, number]

/**
 * Runs the shared paper-viewport composite on a real WebGL context. Unit tests
 * mock the renderer, so they cannot see shader, blending, or stencil errors.
 */
test('paper viewport composite honours clip, alpha, and draw order', async ({
  page
}) => {
  const shaderErrors: string[] = []
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('THREE.')) {
      shaderErrors.push(message.text())
    }
  })
  await page.goto('/')

  const pixels = await page.evaluate(async () => {
    const load = (id: string) => import(/* @vite-ignore */ `/@id/${id}`)
    const THREE = (await load('three')) as typeof import('three')
    const tr = (await load(
      '@mlightcad/three-renderer'
    )) as typeof import('@mlightcad/three-renderer')

    const size = 100
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      stencil: true,
      preserveDrawingBuffer: true
    })
    renderer.setPixelRatio(1)
    renderer.setSize(size, size)
    renderer.setClearColor(0x000000, 1)
    renderer.autoClear = false
    renderer.clear()

    const camera = new THREE.OrthographicCamera(0, size, size, 0, 0.1, 100)
    camera.position.z = 50
    camera.updateMatrixWorld()

    const quad = (
      x: number,
      width: number,
      z: number,
      color: number,
      opacity = 1
    ) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(width, size),
        new THREE.MeshBasicMaterial({
          color,
          opacity,
          transparent: opacity < 1
        })
      )
      mesh.position.set(x + width / 2, size / 2, z)
      return mesh
    }

    // Paper: blue is drawn after the viewport (key 2 > 1), green before it.
    const paper = new THREE.Scene()
    paper.add(quad(0, 20, 2, 0x0000ff), quad(20, 20, 0, 0x00ff00))
    renderer.render(paper, camera)

    // Model: opaque red, then half-transparent white from x = 60.
    const model = new THREE.Scene()
    model.add(quad(0, 60, 0, 0xff0000), quad(60, 40, 0, 0xffffff, 0.5))

    const target = tr.actrEnsureViewportRenderTarget(
      renderer,
      undefined,
      size,
      size
    )
    tr.actrRenderToViewportTarget(renderer, target, () => {
      renderer.setViewport(0, 0, size, size)
      renderer.render(model, camera)
    })
    renderer.setViewport(0, 0, size, size)
    // Clip keeps the lower half only.
    tr.actrCompositeViewportRenderTarget(
      renderer,
      target,
      tr.actrPaperDrawOrderNdcZ(camera, { x: 50, y: 50 }, 1),
      camera,
      [
        { x: 0, y: 0 },
        { x: size, y: 0 },
        { x: size, y: 50 },
        { x: 0, y: 50 }
      ]
    )

    const gl = renderer.getContext()
    const read = (x: number, y: number) => {
      const data = new Uint8Array(4)
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, data)
      return [data[0], data[1], data[2]] as [number, number, number]
    }
    const result = {
      laterPaper: read(10, 25),
      earlierPaper: read(30, 25),
      model: read(50, 25),
      translucent: read(80, 25),
      clippedPaper: read(30, 75),
      clippedModel: read(50, 75)
    }
    target.dispose()
    renderer.dispose()
    return result
  })

  const expectRgb = (actual: Rgb, expected: Rgb) =>
    actual.forEach((channel, i) =>
      expect(Math.abs(channel - expected[i]!)).toBeLessThanOrEqual(3)
    )
  expectRgb(pixels.laterPaper, [0, 0, 255])
  expectRgb(pixels.earlierPaper, [255, 0, 0])
  expectRgb(pixels.model, [255, 0, 0])
  // Same result as blending 50 % white straight onto the canvas.
  expectRgb(pixels.translucent, [128, 128, 128])
  expectRgb(pixels.clippedPaper, [0, 255, 0])
  expectRgb(pixels.clippedModel, [0, 0, 0])
  expect(shaderErrors).toEqual([])
})
