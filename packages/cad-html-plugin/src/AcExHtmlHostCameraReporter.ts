import type { AcExHtmlHostCameraReport } from '@mlightcad/cad-html-core'

/** Camera report fields before frame sequencing and timestamping. */
export type AcExHtmlHostCameraReportData = Omit<
  AcExHtmlHostCameraReport,
  'frame' | 'sentAt'
>

/** Reporter options for the host camera stream. */
export interface AcExHtmlHostCameraReporterOptions {
  window: Window
  getReport: () => AcExHtmlHostCameraReportData | null
  emit: (report: AcExHtmlHostCameraReport) => void
}

/** Opt-in camera stream controller. */
export interface AcExHtmlHostCameraReporter {
  setEnabled: (enabled: boolean) => void
  /** Schedules a report after the current render if the camera changed. */
  afterRender: () => void
  dispose: () => void
}

/**
 * Reports camera changes once after rendering, without running a frame loop
 * while disabled or emitting duplicate camera states.
 */
export function setupAcExHtmlHostCameraReporter(
  options: AcExHtmlHostCameraReporterOptions
): AcExHtmlHostCameraReporter {
  const { window: win, getReport, emit } = options
  let enabled = false
  let disposed = false
  let frameHandle: number | null = null
  let frame = 0
  let lastMode: AcExHtmlHostCameraReportData['mode'] | null = null
  let lastLayoutId = ''
  let lastCenterX = 0
  let lastCenterY = 0
  let lastZoom = 0
  let lastPixelsPerUnit: number | null = null
  let lastViewportWidth = 0
  let lastViewportHeight = 0
  let lastDevicePixelRatio = 0
  let lastHasTransform = false
  let lastA = 0
  let lastB = 0
  let lastC = 0
  let lastD = 0
  let lastE = 0
  let lastF = 0
  let lastHasWorldToClip = false
  let lastWorldToClip: Float64Array | null = null

  const isUnchanged = (report: AcExHtmlHostCameraReportData) => {
    if (
      lastMode === null ||
      report.mode !== lastMode ||
      report.layoutId !== lastLayoutId ||
      report.centerX !== lastCenterX ||
      report.centerY !== lastCenterY ||
      report.zoom !== lastZoom ||
      report.pixelsPerUnit !== lastPixelsPerUnit ||
      report.viewport.width !== lastViewportWidth ||
      report.viewport.height !== lastViewportHeight ||
      report.viewport.devicePixelRatio !== lastDevicePixelRatio
    ) {
      return false
    }
    if (report.worldToClip === null || !lastHasWorldToClip) {
      if (report.worldToClip !== null || lastHasWorldToClip) return false
    } else {
      for (let index = 0; index < 16; index += 1) {
        if (report.worldToClip[index] !== lastWorldToClip?.[index]) {
          return false
        }
      }
    }
    if (report.worldToCss === null || !lastHasTransform) {
      return report.worldToCss === null && !lastHasTransform
    }
    return (
      report.worldToCss[0] === lastA &&
      report.worldToCss[1] === lastB &&
      report.worldToCss[2] === lastC &&
      report.worldToCss[3] === lastD &&
      report.worldToCss[4] === lastE &&
      report.worldToCss[5] === lastF
    )
  }

  const remember = (report: AcExHtmlHostCameraReportData) => {
    lastMode = report.mode
    lastLayoutId = report.layoutId
    lastCenterX = report.centerX
    lastCenterY = report.centerY
    lastZoom = report.zoom
    lastPixelsPerUnit = report.pixelsPerUnit
    lastViewportWidth = report.viewport.width
    lastViewportHeight = report.viewport.height
    lastDevicePixelRatio = report.viewport.devicePixelRatio
    lastHasTransform = report.worldToCss !== null
    if (report.worldToCss) {
      lastA = report.worldToCss[0]
      lastB = report.worldToCss[1]
      lastC = report.worldToCss[2]
      lastD = report.worldToCss[3]
      lastE = report.worldToCss[4]
      lastF = report.worldToCss[5]
    }
    lastHasWorldToClip = report.worldToClip !== null
    if (report.worldToClip) {
      lastWorldToClip ??= new Float64Array(16)
      for (let index = 0; index < 16; index += 1) {
        lastWorldToClip[index] = report.worldToClip[index]
      }
    }
  }

  const send = () => {
    if (!enabled || disposed) return
    const report = getReport()
    if (!report || isUnchanged(report)) return
    remember(report)
    frame += 1
    emit({
      ...report,
      frame,
      sentAt: win.performance.now()
    })
  }

  const cancelFrame = () => {
    if (frameHandle === null) return
    win.cancelAnimationFrame(frameHandle)
    frameHandle = null
  }

  return {
    setEnabled: next => {
      if (disposed || next === enabled) return
      enabled = next
      cancelFrame()
      if (!next) {
        lastMode = null
        return
      }
      lastMode = null
      send()
    },
    afterRender: () => {
      if (!enabled || disposed || frameHandle !== null) return
      frameHandle = win.requestAnimationFrame(() => {
        frameHandle = null
        send()
      })
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      enabled = false
      cancelFrame()
      lastMode = null
    }
  }
}
