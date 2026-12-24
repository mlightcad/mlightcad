import {
  AcDbLayout,
  AcDbPlotPaperUnits,
  AcDbPlotRotation,
  AcDbPlotType,
  AcGeBox2d,
  AcGePoint2d
} from '@mlightcad/data-model'

import {
  ACAP_PAPER_EXTERIOR_BACKGROUND,
  acapResolvePaperBackgroundVisual,
  acapResolvePaperSheetBox
} from '../src/util/AcApPaperSheetBox'

function paperLayout(
  overrides: {
    plotPaperSize?: { x: number; y: number }
    plotPaperUnits?: AcDbPlotPaperUnits
    plotRotation?: AcDbPlotRotation
    plotType?: AcDbPlotType
    modelType?: boolean
    limits?: { min: { x: number; y: number }; max: { x: number; y: number } }
  } = {}
): AcDbLayout {
  const layout = new AcDbLayout()
  layout.plotPaperSize = new AcGePoint2d(
    overrides.plotPaperSize?.x ?? 215.9,
    overrides.plotPaperSize?.y ?? 279.4
  )
  layout.plotPaperUnits =
    overrides.plotPaperUnits ?? AcDbPlotPaperUnits.kInches
  layout.plotRotation =
    overrides.plotRotation ?? AcDbPlotRotation.k90degrees
  layout.plotType = overrides.plotType ?? AcDbPlotType.kLayout
  if (overrides.modelType != null) {
    layout.modelType = overrides.modelType
  }
  if (overrides.limits) {
    layout.limits = new AcGeBox2d(
      new AcGePoint2d(overrides.limits.min.x, overrides.limits.min.y),
      new AcGePoint2d(overrides.limits.max.x, overrides.limits.max.y)
    )
  }
  return layout
}

describe('acapResolvePaperSheetBox', () => {
  it('uses LIMMIN/LIMMAX when they match the rotated ANSI A sheet', () => {
    const box = acapResolvePaperSheetBox(
      paperLayout({
        limits: {
          min: { x: 1.1209572829115086, y: 0.7224011963106487 },
          max: { x: 12.120957042615617, y: 9.222400956014758 }
        }
      })
    )
    expect(box).toBeDefined()
    expect(box!.min.x).toBeCloseTo(1.1209572829115086, 6)
    expect(box!.min.y).toBeCloseTo(0.7224011963106487, 6)
    expect(box!.max.x - box!.min.x).toBeCloseTo(11, 5)
    expect(box!.max.y - box!.min.y).toBeCloseTo(8.5, 5)
  })

  it('offsets the sheet by its printable margins when limits are stale', () => {
    const layout = paperLayout({
      limits: { min: { x: 0, y: 0 }, max: { x: 12, y: 9 } }
    })
    // At 90 degrees the top margin is on the left, the left one at the bottom.
    layout.plotPaperMargins = { left: 6.35, bottom: 10, right: 6.35, top: 12.7 }
    const box = acapResolvePaperSheetBox(layout)
    expect(box!.min.x).toBeCloseTo(-0.5, 6)
    expect(box!.min.y).toBeCloseTo(-0.25, 6)
    expect(box!.max.x).toBeCloseTo(10.5, 6)
    expect(box!.max.y).toBeCloseTo(8.25, 6)
  })

  it('starts at (0,0) when limits are stale and the paper has no margins', () => {
    const box = acapResolvePaperSheetBox(
      paperLayout({
        limits: {
          min: { x: 0, y: 0 },
          max: { x: 12, y: 9 }
        }
      })
    )
    expect(box).toBeDefined()
    expect(box!.min).toEqual({ x: 0, y: 0 })
    expect(box!.max.x).toBeCloseTo(11, 5)
    expect(box!.max.y).toBeCloseTo(8.5, 5)
  })

  it('converts millimetre paper without rotation', () => {
    const box = acapResolvePaperSheetBox(
      paperLayout({
        plotPaperSize: { x: 420, y: 297 },
        plotPaperUnits: AcDbPlotPaperUnits.kMillimeters,
        plotRotation: AcDbPlotRotation.k0degrees,
        limits: {
          min: { x: 0, y: 0 },
          max: { x: 12, y: 9 }
        }
      })
    )
    expect(box).toEqual({
      min: { x: 0, y: 0 },
      max: { x: 420, y: 297 }
    })
  })

  it('returns undefined for model-type layouts', () => {
    expect(
      acapResolvePaperSheetBox(paperLayout({ modelType: true }))
    ).toBeUndefined()
  })

  it('still resolves a sheet when plot area is Extents', () => {
    // Display paper background follows page-setup size, not Plot Area.
    const box = acapResolvePaperSheetBox(
      paperLayout({
        plotType: AcDbPlotType.kExtents,
        plotPaperSize: { x: 420, y: 297 },
        plotPaperUnits: AcDbPlotPaperUnits.kMillimeters,
        plotRotation: AcDbPlotRotation.k0degrees
      })
    )
    expect(box).toEqual({
      min: { x: 0, y: 0 },
      max: { x: 420, y: 297 }
    })
  })

  it('keeps the page-setup paper when limits are a multiple of it', () => {
    // AutoCAD shows the A4 sheet in the lower-left corner of the 10:1 frame.
    const layout = paperLayout({
      plotType: AcDbPlotType.kExtents,
      plotPaperSize: { x: 297, y: 210 },
      plotPaperUnits: AcDbPlotPaperUnits.kMillimeters,
      plotRotation: AcDbPlotRotation.k0degrees,
      limits: { min: { x: 0, y: 0 }, max: { x: 2970, y: 2100 } }
    })
    layout.extents.min.set(0, 0, 0)
    layout.extents.max.set(2970, 2100, 0)
    expect(acapResolvePaperSheetBox(layout)).toEqual({
      min: { x: 0, y: 0 },
      max: { x: 297, y: 210 }
    })
  })

  it('falls back to layout limits when paper size is missing', () => {
    const box = acapResolvePaperSheetBox(
      paperLayout({
        plotPaperSize: { x: 0, y: 297 },
        limits: {
          min: { x: -10, y: -5 },
          max: { x: 200, y: 280 }
        }
      })
    )
    expect(box).toEqual({
      min: { x: -10, y: -5 },
      max: { x: 200, y: 280 }
    })
  })
})

describe('acapResolvePaperBackgroundVisual', () => {
  const sheet = {
    min: { x: 0, y: 0 },
    max: { x: 210, y: 297 }
  }

  it('uses paper colour alone in model space', () => {
    expect(
      acapResolvePaperBackgroundVisual({
        isModelSpace: true,
        displayPaperBackground: true,
        paperAreaColor: 0xffffff,
        exteriorColor: ACAP_PAPER_EXTERIOR_BACKGROUND,
        sheetBox: sheet
      })
    ).toEqual({ clearColor: 0xffffff, sheetFill: undefined })
  })

  it('splits clear and sheet when display paper background is on', () => {
    expect(
      acapResolvePaperBackgroundVisual({
        isModelSpace: false,
        displayPaperBackground: true,
        paperAreaColor: 0xffffff,
        exteriorColor: ACAP_PAPER_EXTERIOR_BACKGROUND,
        sheetBox: sheet
      })
    ).toEqual({
      clearColor: ACAP_PAPER_EXTERIOR_BACKGROUND,
      sheetFill: { color: 0xffffff, box: sheet }
    })
  })

  it('falls back to a single colour when the sheet is missing', () => {
    expect(
      acapResolvePaperBackgroundVisual({
        isModelSpace: false,
        displayPaperBackground: true,
        paperAreaColor: 0x112233,
        exteriorColor: ACAP_PAPER_EXTERIOR_BACKGROUND,
        sheetBox: undefined
      })
    ).toEqual({ clearColor: 0x112233, sheetFill: undefined })
  })

  it('uses paper colour for the whole canvas when the option is off', () => {
    expect(
      acapResolvePaperBackgroundVisual({
        isModelSpace: false,
        displayPaperBackground: false,
        paperAreaColor: 0xabcdef,
        exteriorColor: ACAP_PAPER_EXTERIOR_BACKGROUND,
        sheetBox: sheet
      })
    ).toEqual({ clearColor: 0xabcdef, sheetFill: undefined })
  })
})
