import * as THREE from 'three'

import {
  actrCompositeViewportRenderTarget,
  actrEnsureViewportRenderTarget,
  actrPaperDrawOrderNdcZ,
  actrRenderToViewportTarget
} from '../src/viewport/AcTrPaperViewportComposite'

function createPaperCamera() {
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100)
  camera.position.set(0, 0, 10)
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  return camera
}

function createRenderer(pixelRatio = 1) {
  let target: THREE.WebGLRenderTarget | null = null
  let clearHex = 0x123456
  let clearAlpha = 1
  const renderer = {
    autoClear: true,
    outputColorSpace: THREE.SRGBColorSpace,
    getPixelRatio: () => pixelRatio,
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {
      target = next
    },
    getClearColor: (color: THREE.Color) => color.setHex(clearHex),
    getClearAlpha: () => clearAlpha,
    setClearColor: (color: number, alpha: number) => {
      clearHex = color
      clearAlpha = alpha
    },
    clear: jest.fn(),
    clearStencil: jest.fn(),
    render: jest.fn()
  }
  return {
    mock: renderer,
    gl: renderer as unknown as THREE.WebGLRenderer,
    clearState: () => ({ clearHex, clearAlpha })
  }
}

describe('actrPaperDrawOrderNdcZ', () => {
  it('shifts NDC depth toward the camera as the draw-order key grows', () => {
    const camera = createPaperCamera()
    const behind = actrPaperDrawOrderNdcZ(camera, { x: 0, y: 0 }, 1)
    const front = actrPaperDrawOrderNdcZ(camera, { x: 0, y: 0 }, 4)
    expect(front).toBeLessThan(behind)
  })

  it('stays inside the clip volume for keys beyond the camera range', () => {
    const camera = createPaperCamera()
    expect(actrPaperDrawOrderNdcZ(camera, { x: 0, y: 0 }, 1e6)).toBe(-1)
    expect(actrPaperDrawOrderNdcZ(camera, { x: 0, y: 0 }, -1e6)).toBe(1)
  })
})

describe('actrEnsureViewportRenderTarget', () => {
  it('reuses one antialiased target while the canvas size is unchanged', () => {
    const { gl } = createRenderer(2)
    const first = actrEnsureViewportRenderTarget(gl, undefined, 100, 50)
    expect([first.width, first.height]).toEqual([200, 100])
    expect(first.samples).toBeGreaterThan(0)
    expect(actrEnsureViewportRenderTarget(gl, first, 100, 50)).toBe(first)
  })

  it('matches the sample count of an export destination', () => {
    const { gl } = createRenderer()
    const canvasTarget = actrEnsureViewportRenderTarget(gl, undefined, 10, 10)
    const disposed = jest.fn()
    canvasTarget.addEventListener('dispose', disposed)
    const destination: THREE.WebGLRenderTarget = new THREE.WebGLRenderTarget(
      10,
      10
    )
    gl.setRenderTarget(destination)
    const exportTarget = actrEnsureViewportRenderTarget(
      gl,
      canvasTarget,
      10,
      10
    )
    expect(exportTarget.samples).toBe(0)
    expect(disposed).toHaveBeenCalledTimes(1)
  })
})

describe('actrRenderToViewportTarget', () => {
  it('restores the destination and clear state when drawing throws', () => {
    const { gl, clearState } = createRenderer()
    const target = new THREE.WebGLRenderTarget(4, 4)
    expect(() =>
      actrRenderToViewportTarget(gl, target, () => {
        expect(gl.getRenderTarget()).toBe(target)
        expect(clearState().clearAlpha).toBe(0)
        throw new Error('draw failed')
      })
    ).toThrow('draw failed')
    expect(gl.getRenderTarget()).toBeNull()
    expect(gl.autoClear).toBe(true)
    expect(clearState()).toEqual({ clearHex: 0x123456, clearAlpha: 1 })
  })
})

describe('actrCompositeViewportRenderTarget', () => {
  const target = new THREE.WebGLRenderTarget(4, 4)

  function compositeStencil(clipPolygon?: { x: number; y: number }[]) {
    const { gl, mock } = createRenderer()
    const passes: { write: boolean; func: number }[] = []
    mock.render.mockImplementation((scene: THREE.Scene) => {
      const material = (scene.children[0] as THREE.Mesh)
        .material as THREE.Material
      passes.push({ write: material.stencilWrite, func: material.stencilFunc })
    })
    actrCompositeViewportRenderTarget(
      gl,
      target,
      0,
      createPaperCamera(),
      clipPolygon
    )
    return passes
  }

  it('stencil-tests the composite quad for a clipped viewport', () => {
    const passes = compositeStencil([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 0, y: 4 }
    ])
    expect(passes).toEqual([
      { write: true, func: THREE.AlwaysStencilFunc },
      { write: true, func: THREE.EqualStencilFunc }
    ])
  })

  it('draws without a stencil test after a clipped viewport', () => {
    const passes = compositeStencil()
    expect(passes).toHaveLength(1)
    expect(passes[0]!.write).toBe(false)
  })
})
