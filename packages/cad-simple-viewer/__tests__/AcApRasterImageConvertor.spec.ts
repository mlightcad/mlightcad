/** @jest-environment jsdom */

jest.mock('../src/app', () => ({
  AcApDocManager: {
    instance: {
      curView: null
    }
  }
}))

jest.mock('../src/view', () => ({
  AcTrView2d: class AcTrView2d {}
}))

import { AcGeBox2d, AcGePoint2d } from '@mlightcad/data-model'
import * as THREE from 'three'

import { AcApDocManager } from '../src/app'
import { AcApRasterImageConvertor } from '../src/command/convert/AcApRasterImageConvertor'

type RasterImageConvertorTestApi = {
  resolveOutputSize: (
    longSide: number,
    aspect: number
  ) => { width: number; height: number }
  resolveRenderSizeForCenterCrop: (
    targetWidth: number,
    targetHeight: number,
    sourceAspect: number
  ) => { width: number; height: number }
  getBoundsAspect: (bounds: AcGeBox2d) => number
  captureEncoded: (
    bounds?: AcGeBox2d,
    longSide?: number
  ) => Promise<{ dataUrl: string } | undefined>
}

function convertorApi(): RasterImageConvertorTestApi {
  return new AcApRasterImageConvertor() as unknown as RasterImageConvertorTestApi
}

function mockExportView(pixelRatio = 1) {
  const cadScene = { tag: 'cad-scene' }
  const renderForExport = jest.fn()
  const render = jest.fn()
  const applyExportCamera = jest.fn()
  const layoutView = {
    width: 800,
    height: 600,
    applyExportCamera,
    renderForExport,
    render,
    renderObject: jest.fn()
  }
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
  const pixels = new Uint8Array(4)
  const renderTarget = {
    texture: { colorSpace: '' },
    dispose: jest.fn()
  }
  const WebGLRenderTarget = jest
    .spyOn(THREE, 'WebGLRenderTarget')
    .mockImplementation(
      () => renderTarget as unknown as THREE.WebGLRenderTarget
    )

  const gl = {
    VIEWPORT: 0x0ba2,
    LINES: 1,
    LINE_LOOP: 2,
    LINE_STRIP: 3,
    getExtension: jest.fn(() => null),
    getParameter: jest.fn(() => [0, 0, 1600, 1200]),
    viewport: jest.fn(),
    drawArrays: jest.fn()
  }
  const renderer = {
    getContext: jest.fn(() => gl),
    getScissorTest: jest.fn(() => false),
    getPixelRatio: jest.fn(() => pixelRatio),
    getRenderTarget: jest.fn(() => null),
    setPixelRatio: jest.fn(),
    setSize: jest.fn(),
    setRenderTarget: jest.fn(),
    setViewport: jest.fn(),
    setScissorTest: jest.fn(),
    readRenderTargetPixels: jest.fn(
      (
        _target: unknown,
        _x: number,
        _y: number,
        _w: number,
        _h: number,
        out: Uint8Array
      ) => {
        out.set(pixels)
      }
    )
  }
  const rendererWrapper = {
    internalRenderer: renderer,
    updateLineResolution: jest.fn(),
    setSize: jest.fn(),
    syncCameraZoom: jest.fn()
  }
  const view = {
    width: 800,
    height: 600,
    waitUntilIdle: jest.fn(async () => true),
    activeLayoutView: layoutView,
    renderer: rendererWrapper,
    internalCamera: camera,
    cadScene,
    isDirty: false,
    syncLineWeightsForExport: jest.fn()
  }
  ;(AcApDocManager as unknown as { instance: { curView: unknown } }).instance =
    {
      curView: view
    }

  return {
    view,
    layoutView,
    renderForExport,
    render,
    applyExportCamera,
    WebGLRenderTarget,
    renderTarget,
    rendererWrapper,
    gl
  }
}

describe('AcApRasterImageConvertor sizing helpers', () => {
  it('resolveOutputSize keeps long side on width for landscape aspect', () => {
    const api = convertorApi()

    expect(api.resolveOutputSize(1024, 2)).toEqual({
      width: 1024,
      height: 512
    })
  })

  it('resolveOutputSize keeps long side on height for portrait aspect', () => {
    const api = convertorApi()

    expect(api.resolveOutputSize(1024, 0.5)).toEqual({
      width: 512,
      height: 1024
    })
  })

  it('resolveRenderSizeForCenterCrop extends width when source is wider', () => {
    const api = convertorApi()

    expect(api.resolveRenderSizeForCenterCrop(800, 600, 2)).toEqual({
      width: 1200,
      height: 600
    })
  })

  it('resolveRenderSizeForCenterCrop extends height when source is taller', () => {
    const api = convertorApi()

    expect(api.resolveRenderSizeForCenterCrop(800, 600, 0.5)).toEqual({
      width: 800,
      height: 1600
    })
  })

  it('getBoundsAspect uses absolute box dimensions', () => {
    const api = convertorApi()
    const bounds = new AcGeBox2d(
      new AcGePoint2d(0, 0),
      new AcGePoint2d(200, 50)
    )

    expect(api.getBoundsAspect(bounds)).toBeCloseTo(4)
  })
})

describe('AcApRasterImageConvertor paper viewport export', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('uses renderForExport so paper viewports are included', async () => {
    const {
      view,
      layoutView,
      renderForExport,
      render,
      applyExportCamera,
      WebGLRenderTarget
    } = mockExportView()
    const api = convertorApi()
    const bounds = new AcGeBox2d(
      new AcGePoint2d(0, 0),
      new AcGePoint2d(100, 50)
    )

    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4)
      }),
      putImageData: jest.fn()
    } as unknown as CanvasRenderingContext2D)
    jest
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,dGVzdA==')

    renderForExport.mockImplementation(() => {
      expect(layoutView.width).toBe(200)
      expect(layoutView.height).toBe(100)
    })

    try {
      const capture = await api.captureEncoded(bounds, 200)

      expect(capture?.dataUrl).toBe('data:image/png;base64,dGVzdA==')
      expect(applyExportCamera).toHaveBeenCalledWith(bounds, 200, 100)
      expect(WebGLRenderTarget).toHaveBeenCalledWith(
        200,
        100,
        expect.objectContaining({ stencilBuffer: true })
      )
      expect(renderForExport).toHaveBeenCalledWith({ tag: 'cad-scene' })
      expect(view.syncLineWeightsForExport).toHaveBeenNthCalledWith(1, 100)
      expect(view.syncLineWeightsForExport).toHaveBeenNthCalledWith(2, 600)
      expect(layoutView.renderObject).not.toHaveBeenCalled()
      expect(layoutView.width).toBe(800)
      expect(layoutView.height).toBe(600)
      expect(render).toHaveBeenCalled()
    } finally {
      WebGLRenderTarget.mockRestore()
    }
  })

  it('keeps colours and line widths as on screen in enlarged images', async () => {
    const {
      renderForExport,
      WebGLRenderTarget,
      layoutView,
      renderTarget,
      rendererWrapper,
      gl
    } = mockExportView()
    const drawArrays = gl.drawArrays
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4)
      }),
      putImageData: jest.fn()
    } as unknown as CanvasRenderingContext2D)
    jest
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,dGVzdA==')
    renderForExport.mockImplementation(() => {
      // The canvas gets the sRGB conversion; a plain render target would not.
      expect(renderTarget).toMatchObject({
        isXRRenderTarget: true,
        texture: { colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' }
      })
      expect(layoutView.width).toBe(800)
      expect(layoutView.height).toBe(600)
      expect(
        rendererWrapper.internalRenderer.setPixelRatio
      ).toHaveBeenLastCalledWith(2)
      gl.drawArrays(gl.LINES, 0, 2)
    })

    try {
      // 800x600 on screen, so lines have to be twice as wide.
      await convertorApi().captureEncoded(undefined, 1600)

      expect(rendererWrapper.updateLineResolution).toHaveBeenCalledWith(
        800,
        600
      )
      expect(drawArrays).toHaveBeenCalledTimes(3)
      expect(gl.drawArrays).toBe(drawArrays)
    } finally {
      WebGLRenderTarget.mockRestore()
    }
  })

  it('scales hairlines from the live drawing buffer on a HiDPI screen', async () => {
    const { renderForExport, WebGLRenderTarget, rendererWrapper, gl } =
      mockExportView(2)
    const drawArrays = gl.drawArrays
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4)
      }),
      putImageData: jest.fn()
    } as unknown as CanvasRenderingContext2D)
    jest
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,dGVzdA==')
    renderForExport.mockImplementation(() => {
      expect(
        rendererWrapper.internalRenderer.setPixelRatio
      ).toHaveBeenLastCalledWith(2)
      gl.drawArrays(gl.LINES, 0, 2)
    })

    try {
      // 800 CSS px at pixel ratio 2 is a 1600 px buffer, so a 1600 px image
      // keeps the screen hairline instead of doubling it again.
      await convertorApi().captureEncoded(undefined, 1600)

      expect(drawArrays).toHaveBeenCalledTimes(1)
      expect(gl.drawArrays).toBe(drawArrays)
    } finally {
      WebGLRenderTarget.mockRestore()
    }
  })

  it('maps enlarged paper exports through the scaled layout size', async () => {
    const {
      view,
      layoutView,
      renderForExport,
      applyExportCamera,
      WebGLRenderTarget,
      rendererWrapper
    } = mockExportView()
    const api = convertorApi()
    const bounds = new AcGeBox2d(
      new AcGePoint2d(0, 0),
      new AcGePoint2d(100, 50)
    )

    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4)
      }),
      putImageData: jest.fn()
    } as unknown as CanvasRenderingContext2D)
    jest
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,dGVzdA==')

    renderForExport.mockImplementation(() => {
      expect(layoutView.width).toBe(800)
      expect(layoutView.height).toBe(400)
      expect(
        rendererWrapper.internalRenderer.setPixelRatio
      ).toHaveBeenLastCalledWith(2)
      expect(
        rendererWrapper.internalRenderer.setViewport
      ).toHaveBeenLastCalledWith(0, 0, 800, 400)
    })

    try {
      await api.captureEncoded(bounds, 1600)

      expect(applyExportCamera).toHaveBeenCalledWith(bounds, 1600, 800)
      expect(WebGLRenderTarget).toHaveBeenCalledWith(
        1600,
        800,
        expect.objectContaining({ stencilBuffer: true })
      )
      expect(rendererWrapper.updateLineResolution).toHaveBeenCalledWith(
        800,
        400
      )
      expect(view.syncLineWeightsForExport).toHaveBeenNthCalledWith(1, 400)
      expect(view.syncLineWeightsForExport).toHaveBeenNthCalledWith(2, 600)
    } finally {
      WebGLRenderTarget.mockRestore()
    }
  })
})
