import {
  AcDbPlotPaperUnits,
  AcDbPlotRotation,
  AcDbPlotType
} from '@mlightcad/data-model'

import {
  acPdfLayoutPlotFromLayout,
  acPdfPaperFromLayout
} from '../src/pdf/AcPdfLayoutPlot'
import {
  computeLayoutPlotPage,
  mapDrawingToPage
} from '../src/pdf/AcPdfPageLayout'

/**
 * Duck-typed layout page setup. Production code only reads these fields.
 */
function layoutSetup(
  overrides: Record<string, unknown> = {}
): Parameters<typeof acPdfPaperFromLayout>[0] {
  return {
    plotPaperSize: { x: 215.9, y: 279.4 },
    plotPaperUnits: AcDbPlotPaperUnits.kInches,
    plotRotation: AcDbPlotRotation.k90degrees,
    plotType: AcDbPlotType.kLayout,
    plotPaperMargins: {
      left: 5.79,
      bottom: 17.79,
      right: 5.79,
      top: 17.79
    },
    // colorwh True Color LIMMIN/LIMMAX: 11×8.5 in sheet offset from (0,0).
    limits: {
      min: { x: 1.1209572829115086, y: 0.7224011963106487 },
      max: { x: 12.120957042615617, y: 9.222400956014758 }
    },
    ...overrides
  } as Parameters<typeof acPdfPaperFromLayout>[0]
}

function expectOnPage(
  layout: ReturnType<typeof computeLayoutPlotPage>,
  x: number,
  y: number
) {
  const p = mapDrawingToPage(layout, x, y)
  expect(p.x).toBeGreaterThanOrEqual(0)
  expect(p.x).toBeLessThanOrEqual(layout.pageWidth)
  expect(p.y).toBeGreaterThanOrEqual(0)
  expect(p.y).toBeLessThanOrEqual(layout.pageHeight)
}

describe('acPdfPaperFromLayout', () => {
  it('plots PDF to the physical sheet, ignoring printer unprintable margins', () => {
    // colorwh.dwg True Color: page setup still stores DWF6 ePlot margins.
    // PDF media has no unprintable border; AutoCAD PDF export keeps the
    // title and legend that sit near the paper edge.
    const spec = acPdfPaperFromLayout(layoutSetup())
    expect(spec).toBeDefined()
    expect(spec!.marginLeftMm ?? 0).toBe(0)
    expect(spec!.marginBottomMm ?? 0).toBe(0)
    expect(spec!.marginRightMm ?? 0).toBe(0)
    expect(spec!.marginTopMm ?? 0).toBe(0)
  })

  it('does not treat model-space limits as a paper sheet origin', () => {
    // Model Fit-to-paper reuses page-setup paper size, but LIMMIN/LIMMAX
    // are drawing limits. A3 metric templates often store 420×297 limits
    // that happen to match the page-setup sheet.
    const spec = acPdfPaperFromLayout(
      layoutSetup({
        modelType: true,
        plotPaperSize: { x: 420, y: 297 },
        plotPaperUnits: AcDbPlotPaperUnits.kMillimeters,
        plotRotation: AcDbPlotRotation.k0degrees,
        limits: {
          min: { x: 0, y: 0 },
          max: { x: 420, y: 297 }
        }
      })
    )
    expect(spec).toBeDefined()
    expect(spec!.originX).toBeUndefined()
    expect(spec!.originY).toBeUndefined()
    expect(spec!.sheetWidth).toBeUndefined()
    expect(spec!.sheetHeight).toBeUndefined()
  })
})

describe('colorwh True Color layout plot', () => {
  it('uses LIMMIN/LIMMAX as the sheet origin when they match ANSI A', () => {
    const spec = acPdfLayoutPlotFromLayout(layoutSetup())
    expect(spec).toBeDefined()
    expect(spec!.originX).toBeCloseTo(1.1209572829115086, 6)
    expect(spec!.originY).toBeCloseTo(0.7224011963106487, 6)
    expect(spec!.sheetWidth).toBeCloseTo(11, 5)
    expect(spec!.sheetHeight).toBeCloseTo(8.5, 5)
  })

  it('keeps edge labels on ANSI A after 90° plot rotation', () => {
    const spec = acPdfLayoutPlotFromLayout(layoutSetup())
    expect(spec).toBeDefined()
    const page = computeLayoutPlotPage(spec!)
    // Title "True Color" sits near layout Y = 8.48 in; legend "Shades"
    // sits near layout X = 10.94 in. Both fall inside 8.5×11 paper, but
    // DWF unprintable margins would push them off the MediaBox.
    expectOnPage(page, 5.24, 8.48)
    expectOnPage(page, 7.6, 8.12)
    expectOnPage(page, 10.94, 6.49)
    expectOnPage(page, 9.89, 7.55)
  })

  it('centers True Color content on the sheet instead of pinning it to (0,0)', () => {
    const spec = acPdfLayoutPlotFromLayout(layoutSetup())
    const page = computeLayoutPlotPage(spec!)
    // Plotting from layout (0,0) put the title on the left MediaBox edge
    // and the legend on the top edge. The layout sheet starts at LIMMIN,
    // so both labels keep a paper margin and the wheel sits nearer center.
    const title = mapDrawingToPage(page, 5.24, 8.48)
    const legend = mapDrawingToPage(page, 10.94, 6.49)
    const wheel = mapDrawingToPage(page, 6.33, 4.55)
    expect(title.x).toBeGreaterThan(36)
    expect(legend.y).toBeLessThan(page.pageHeight - 36)
    expect(Math.abs(wheel.x - page.pageWidth / 2)).toBeLessThan(72)
    expect(Math.abs(wheel.y - page.pageHeight / 2)).toBeLessThan(90)
  })

  it('ignores template limits that do not match the page-setup sheet', () => {
    const spec = acPdfLayoutPlotFromLayout(
      layoutSetup({
        limits: {
          min: { x: 0, y: 0 },
          max: { x: 12, y: 9 }
        }
      })
    )
    // AutoCAD puts (0,0) at the printable corner. At 90 degrees the top margin
    // is on the left and the left margin at the bottom.
    expect(spec!.originX).toBeCloseTo(-17.79 / 25.4, 9)
    expect(spec!.originY).toBeCloseTo(-5.79 / 25.4, 9)
    expect(spec!.sheetWidth).toBeCloseTo(11, 9)
    expect(spec!.sheetHeight).toBeCloseTo(8.5, 9)
  })

  it('uses negative LIMMIN when the sheet is inset by printable margins', () => {
    // makeall ANSI A / lineweights Letter: limits match the sheet but
    // start at about (-0.25, -0.25) so layout (0,0) is the printable origin.
    const spec = acPdfLayoutPlotFromLayout(
      layoutSetup({
        limits: {
          min: { x: -0.25, y: -0.25 },
          max: { x: 10.75, y: 8.25 }
        }
      })
    )
    expect(spec!.originX).toBeCloseTo(-0.25, 6)
    expect(spec!.originY).toBeCloseTo(-0.25, 6)
    const page = computeLayoutPlotPage(spec!)
    const sheetOrigin = mapDrawingToPage(page, -0.25, -0.25)
    expect(sheetOrigin.x).toBeCloseTo(page.pageWidth, 4)
    expect(sheetOrigin.y).toBeCloseTo(0, 4)
    const printable = mapDrawingToPage(page, 0, 0)
    expect(printable.x).toBeLessThan(page.pageWidth)
    expect(printable.y).toBeGreaterThan(0)
  })

  it('does not apply paper-space limits on a model-type layout', () => {
    const spec = acPdfLayoutPlotFromLayout(
      layoutSetup({
        modelType: true
      })
    )
    expect(spec!.originX).toBeUndefined()
    expect(spec!.sheetWidth).toBeUndefined()
  })
})

describe('paper-space plot area other than Layout', () => {
  const a4 = {
    plotPaperSize: { x: 297, y: 210 },
    plotPaperUnits: AcDbPlotPaperUnits.kMillimeters,
    plotRotation: AcDbPlotRotation.k0degrees,
    plotPaperMargins: { left: 0, bottom: 0, right: 0, top: 0 }
  }

  it.each([
    AcDbPlotType.kDisplay,
    AcDbPlotType.kExtents,
    AcDbPlotType.kLimits,
    AcDbPlotType.kView,
    AcDbPlotType.kWindow
  ])('still plots the sheet for plot type %s', plotType => {
    const spec = acPdfLayoutPlotFromLayout(
      layoutSetup({
        ...a4,
        plotType,
        limits: { min: { x: 0, y: 0 }, max: { x: 297, y: 210 } }
      })
    )
    const page = computeLayoutPlotPage(spec!)
    const corner = mapDrawingToPage(page, 297, 210)
    expect(corner.x).toBeCloseTo(page.pageWidth, 6)
    expect(corner.y).toBeCloseTo(page.pageHeight, 6)
  })

  it('plots the A4 sheet 1:1 when the frame is drawn ten times larger', () => {
    const frame = { min: { x: 0, y: 0 }, max: { x: 2970, y: 2100 } }
    const spec = acPdfLayoutPlotFromLayout(
      layoutSetup({
        ...a4,
        plotType: AcDbPlotType.kExtents,
        limits: frame,
        extents: frame
      })
    )
    const page = computeLayoutPlotPage(spec!)
    expect(page.pageWidth).toBeCloseTo((297 * 72) / 25.4, 6)
    const corner = mapDrawingToPage(page, 297, 210)
    expect(corner.x).toBeCloseTo(page.pageWidth, 6)
    expect(corner.y).toBeCloseTo(page.pageHeight, 6)
  })

  it.each([
    ['stale limits', { min: { x: 0, y: 0 }, max: { x: 12, y: 9 } }],
    ['saved limits', { min: { x: -14, y: -40 }, max: { x: 580, y: 380 } }]
  ])('fits a sheet plotted at 1:2 on the paper (%s)', (_name, limits) => {
    const spec = acPdfLayoutPlotFromLayout(
      layoutSetup({
        ...a4,
        plotPaperMargins: { left: 7, bottom: 20, right: 7, top: 20 },
        customPrintScale: { numerator: 1, denominator: 2 },
        limits
      })
    )
    const page = computeLayoutPlotPage(spec!)
    expect(page.pageWidth).toBeCloseTo((297 * 72) / 25.4, 6)
    const min = mapDrawingToPage(page, -14, -40)
    expect(min.x).toBeCloseTo(0, 6)
    expect(min.y).toBeCloseTo(0, 6)
    const max = mapDrawingToPage(page, 580, 380)
    expect(max.x).toBeCloseTo(page.pageWidth, 6)
    expect(max.y).toBeCloseTo(page.pageHeight, 6)
  })
})
