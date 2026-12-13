/** @jest-environment jsdom */

import type { AcExHtmlHostCameraReport } from '@mlightcad/cad-html-core'

import {
  type AcExHtmlHostCameraReportData,
  setupAcExHtmlHostCameraReporter
} from '../src/AcExHtmlHostCameraReporter'

describe('HTML host camera reporter', () => {
  let report: AcExHtmlHostCameraReportData
  let emit: jest.Mock<void, [AcExHtmlHostCameraReport]>
  let getReport: jest.Mock<AcExHtmlHostCameraReportData | null, []>
  let callbacks: FrameRequestCallback[]
  let canceled: number[]
  let previousRequestFrame: PropertyDescriptor | undefined
  let previousCancelFrame: PropertyDescriptor | undefined

  beforeEach(() => {
    report = {
      mode: '2d',
      layoutId: 'model',
      centerX: 0,
      centerY: 0,
      zoom: 1,
      pixelsPerUnit: 0.75,
      viewport: { width: 800, height: 600, devicePixelRatio: 1 },
      worldToCss: [0.75, 0, 0, -0.75, 400, 300],
      worldToClip: null
    }
    emit = jest.fn()
    getReport = jest.fn(() => report)
    callbacks = []
    canceled = []
    previousRequestFrame = Object.getOwnPropertyDescriptor(
      window,
      'requestAnimationFrame'
    )
    previousCancelFrame = Object.getOwnPropertyDescriptor(
      window,
      'cancelAnimationFrame'
    )
    Object.defineProperty(window, 'requestAnimationFrame', {
      configurable: true,
      value: (callback: FrameRequestCallback) => {
        callbacks.push(callback)
        return callbacks.length
      }
    })
    Object.defineProperty(window, 'cancelAnimationFrame', {
      configurable: true,
      value: (frame: number) => canceled.push(frame)
    })
  })

  afterEach(() => {
    if (previousRequestFrame) {
      Object.defineProperty(
        window,
        'requestAnimationFrame',
        previousRequestFrame
      )
    } else {
      Reflect.deleteProperty(window, 'requestAnimationFrame')
    }
    if (previousCancelFrame) {
      Object.defineProperty(window, 'cancelAnimationFrame', previousCancelFrame)
    } else {
      Reflect.deleteProperty(window, 'cancelAnimationFrame')
    }
  })

  it('does no work while disabled and reports immediately when enabled', () => {
    const reporter = setupAcExHtmlHostCameraReporter({
      window,
      getReport,
      emit
    })

    reporter.afterRender()
    expect(getReport).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()

    reporter.setEnabled(true)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ frame: 1, mode: '2d', layoutId: 'model' })
    )
  })

  it('coalesces renders, reports changed camera state once, and skips duplicates', () => {
    const reporter = setupAcExHtmlHostCameraReporter({
      window,
      getReport,
      emit
    })
    reporter.setEnabled(true)
    reporter.afterRender()
    reporter.afterRender()
    expect(callbacks).toHaveLength(1)
    callbacks[0]!(16)
    expect(emit).toHaveBeenCalledTimes(1)

    report.centerX = 12
    reporter.afterRender()
    reporter.afterRender()
    expect(callbacks).toHaveLength(2)
    callbacks[1]!(32)
    expect(emit).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenLastCalledWith(
      expect.objectContaining({ centerX: 12, frame: 2 })
    )
  })

  it('reports viewport changes and stops after disable or dispose', () => {
    const reporter = setupAcExHtmlHostCameraReporter({
      window,
      getReport,
      emit
    })
    reporter.setEnabled(true)
    report.viewport.width = 640
    reporter.afterRender()
    callbacks[0]!(16)
    expect(emit).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        frame: 2,
        viewport: expect.objectContaining({ width: 640 })
      })
    )

    reporter.afterRender()
    reporter.setEnabled(false)
    expect(canceled).toContain(2)
    callbacks[1]!(32)
    expect(emit).toHaveBeenCalledTimes(2)

    reporter.setEnabled(true)
    expect(emit).toHaveBeenCalledTimes(3)
    reporter.dispose()
    reporter.afterRender()
    expect(callbacks).toHaveLength(2)
    expect(emit).toHaveBeenCalledTimes(3)
  })

  it('reports changed 3D world-to-clip matrices', () => {
    const reporter = setupAcExHtmlHostCameraReporter({
      window,
      getReport,
      emit
    })
    reporter.setEnabled(true)
    report = {
      ...report,
      mode: 'orbit',
      pixelsPerUnit: null,
      worldToCss: null,
      worldToClip: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    }
    reporter.afterRender()
    callbacks[0]!(16)
    expect(emit).toHaveBeenCalledTimes(2)

    report = {
      ...report,
      worldToClip: [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    }
    reporter.afterRender()
    callbacks[1]!(32)
    expect(emit).toHaveBeenCalledTimes(3)
    expect(emit).toHaveBeenLastCalledWith(
      expect.objectContaining({ worldToClip: report.worldToClip, frame: 3 })
    )

    reporter.afterRender()
    callbacks[2]!(48)
    expect(emit).toHaveBeenCalledTimes(3)
  })

  it('reports complete orbit position, target, and distance changes', () => {
    const reporter = setupAcExHtmlHostCameraReporter({
      window,
      getReport,
      emit
    })
    reporter.setEnabled(true)
    report = {
      ...report,
      mode: 'orbit',
      pixelsPerUnit: null,
      worldToCss: null,
      worldToClip: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      position: { x: 10, y: 20, z: 30 },
      target: { x: 1, y: 2, z: 3 },
      distance: Math.sqrt(9 * 9 + 18 * 18 + 27 * 27)
    }
    reporter.afterRender()
    callbacks[0]!(16)
    expect(emit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        position: report.position,
        target: report.target,
        distance: report.distance
      })
    )

    report = {
      ...report,
      position: { x: 11, y: 20, z: 30 },
      distance: Math.sqrt(10 * 10 + 18 * 18 + 27 * 27)
    }
    reporter.afterRender()
    callbacks[1]!(32)
    expect(emit).toHaveBeenCalledTimes(3)
    expect(emit).toHaveBeenLastCalledWith(
      expect.objectContaining({ position: report.position })
    )
  })
})
