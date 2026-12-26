import {
  AcDbBlockTableRecord,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLayout,
  AcDbLine,
  AcDbPlotPaperUnits,
  AcDbPlotRotation,
  AcDbViewport,
  AcGeBox2d,
  AcGePoint2d,
  AcGePoint3d
} from '@mlightcad/data-model'
import { PDFDocument } from 'pdf-lib'

import { exportDatabaseToPdf } from '../src/AcPdfExport'
import type { AcPdfExportOptions } from '../src/AcPdfExportOptions'
import {
  acPdfLayoutSheetBox,
  acPdfOrientLayoutPlot
} from '../src/pdf/AcPdfLayoutPlot'
import * as pageLayout from '../src/pdf/AcPdfPageLayout'
import {
  type AcPdfLayoutPlotSpec,
  type AcPdfPageLayout,
  computeLayoutPlotPage,
  computePageLayout,
  mapDrawingToPage
} from '../src/pdf/AcPdfPageLayout'

const MM = 72 / 25.4

function box(minX: number, minY: number, maxX: number, maxY: number) {
  const b = new AcGeBox2d()
  b.min.set(minX, minY)
  b.max.set(maxX, maxY)
  return b
}

function expectBoxOnPage(
  page: AcPdfPageLayout,
  b: { minX: number; minY: number; maxX: number; maxY: number }
) {
  for (const [x, y] of [
    [b.minX, b.minY],
    [b.maxX, b.minY],
    [b.maxX, b.maxY],
    [b.minX, b.maxY]
  ] as const) {
    const p = mapDrawingToPage(page, x, y)
    expect(p.x).toBeGreaterThan(-1e-3)
    expect(p.x).toBeLessThan(page.pageWidth + 1e-3)
    expect(p.y).toBeGreaterThan(-1e-3)
    expect(p.y).toBeLessThan(page.pageHeight + 1e-3)
  }
}

describe('acPdfOrientLayoutPlot', () => {
  const portrait: AcPdfLayoutPlotSpec = {
    widthMm: 210,
    heightMm: 297,
    paperUnits: 'mm',
    rotation: 0
  }

  it('returns the same spec for default, matching and square paper', () => {
    expect(acPdfOrientLayoutPlot(portrait, 'default', 'rotate')).toBe(portrait)
    expect(acPdfOrientLayoutPlot(portrait, undefined, 'rotate')).toBe(portrait)
    expect(acPdfOrientLayoutPlot(portrait, 'portrait', 'rotate')).toBe(portrait)
    const square = { ...portrait, heightMm: 210 }
    expect(acPdfOrientLayoutPlot(square, 'landscape', 'rotate')).toBe(square)
  })

  it.each([
    [0, 90],
    [90, 0],
    [180, 270],
    [270, 0]
  ] as const)(
    'turns rotation %s into %s and keeps the whole sheet at 1:1',
    (from, to) => {
      const swap = from === 90 || from === 270
      // Inch sheet offset by LIMMIN.
      const spec: AcPdfLayoutPlotSpec = {
        widthMm: 215.9,
        heightMm: 279.4,
        paperUnits: 'inch',
        rotation: from,
        originX: -0.25,
        originY: 0.72,
        sheetWidth: swap ? 11 : 8.5,
        sheetHeight: swap ? 8.5 : 11
      }
      const turned = acPdfOrientLayoutPlot(spec, 'landscape', 'rotate')
      expect(turned.rotation).toBe(to)
      const page = computeLayoutPlotPage(turned)
      expect(page.pageWidth).toBeCloseTo(792, 4)
      expect(page.pageHeight).toBeCloseTo(612, 4)
      expect(page.scale).toBe(72)
      expectBoxOnPage(page, acPdfLayoutSheetBox(turned))
    }
  )

  it('keeps fitted content upright', () => {
    const rotated = { ...portrait, rotation: 90 as const }
    expect(
      acPdfOrientLayoutPlot(rotated, 'landscape', 'upright')
    ).toMatchObject({ widthMm: 297, heightMm: 210, rotation: 0 })
    expect(acPdfOrientLayoutPlot(rotated, 'portrait', 'upright')).toMatchObject(
      {
        widthMm: 210,
        heightMm: 297,
        rotation: 0
      }
    )
  })
})

describe('computePageLayout orientation', () => {
  const wide = box(0, 0, 400, 100)

  it('leaves the page unchanged by default', () => {
    expect(
      computePageLayout(wide, { insunits: 4, orientation: 'default' })
    ).toEqual(computePageLayout(wide, { insunits: 4 }))
  })

  it('swaps the page and refits upright content', () => {
    const base = computePageLayout(wide, { insunits: 4 })
    const page = computePageLayout(wide, {
      insunits: 4,
      orientation: 'portrait'
    })
    expect(page.pageWidth).toBeCloseTo(base.pageHeight, 6)
    expect(page.pageHeight).toBeCloseTo(base.pageWidth, 6)
    expect(page.rotation ?? 0).toBe(0)
    expectBoxOnPage(page, { minX: 0, minY: 0, maxX: 400, maxY: 100 })
  })

  it('orients empty, fixed and Letter fallback pages', () => {
    const inputs = [
      [new AcGeBox2d(), { insunits: 4 }],
      [wide, { insunits: 4, paper: { widthMm: 420, heightMm: 297 } }],
      [box(0, 0, 10, 8), { insunits: 0 }]
    ] as const
    for (const [bbox, input] of inputs) {
      const page = computePageLayout(bbox, {
        ...input,
        orientation: 'portrait'
      })
      expect(page.pageHeight).toBeGreaterThan(page.pageWidth)
    }
  })
})

/** A4 portrait page setup whose drawn frame extends far past the sheet. */
function createLayoutDb(options: { paperLine?: boolean } = {}) {
  const db = new AcDbDatabase()
  db.createDefaultData()
  acdbHostApplicationServices().workingDatabase = db
  db.tables.blockTable.modelSpace.appendEntity(
    new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(100, 40, 0))
  )
  const paper = new AcDbBlockTableRecord()
  paper.name = '*Paper_Space7'
  db.tables.blockTable.add(paper)
  if (options.paperLine !== false) {
    paper.appendEntity(
      new AcDbLine(new AcGePoint3d(10, 10, 0), new AcGePoint3d(1000, 700, 0))
    )
  }
  const layout = new AcDbLayout()
  layout.layoutName = 'Sheet'
  layout.tabOrder = 1
  layout.blockTableRecordId = paper.objectId
  layout.plotPaperSize = new AcGePoint2d(210, 297)
  layout.plotPaperUnits = AcDbPlotPaperUnits.kMillimeters
  layout.plotRotation = AcDbPlotRotation.k0degrees
  db.objects.layout.setAt(layout.layoutName, layout)
  return { db, paperId: paper.objectId }
}

async function lastPageSize(db: AcDbDatabase, options: AcPdfExportOptions) {
  const doc = await PDFDocument.load(await exportDatabaseToPdf(db, options))
  return doc.getPage(doc.getPageCount() - 1).getSize()
}

describe('paper-space area and orientation export', () => {
  afterEach(() => jest.restoreAllMocks())

  it.each(['all', 'current'] as const)(
    'fits all paper entities onto the sheet (%s)',
    async layouts => {
      const { db, paperId } = createLayoutDb()
      const fit = jest.spyOn(pageLayout, 'computeFitToLayoutPaper')
      const target = layouts === 'current' ? { blockId: paperId } : {}
      const size = await lastPageSize(db, {
        layouts,
        ...target,
        paperSpaceArea: 'extents'
      })
      expect(size.width).toBeCloseTo(210 * MM, 3)
      expect(size.height).toBeCloseTo(297 * MM, 3)
      const call = fit.mock.calls.find(([bbox]) => bbox.max.x > 900)
      expect(call).toBeDefined()
      const [bbox, spec] = call!
      expect(bbox.max.x).toBeCloseTo(1000, 3)
      expect(bbox.max.y).toBeCloseTo(700, 3)
      expectBoxOnPage(pageLayout.computeFitToLayoutPaper(bbox, spec), {
        minX: 10,
        minY: 10,
        maxX: 1000,
        maxY: 700
      })
    }
  )

  it('counts viewport content only inside the viewport frame', async () => {
    const { db, paperId } = createLayoutDb({ paperLine: false })
    db.tables.blockTable.modelSpace.appendEntity(
      new AcDbLine(new AcGePoint3d(-9e4, -9e4, 0), new AcGePoint3d(9e4, 9e4, 0))
    )
    const viewport = new AcDbViewport()
    viewport.number = 2
    viewport.centerPoint = new AcGePoint3d(300, 200, 0)
    viewport.width = 400
    viewport.height = 200
    viewport.viewCenter = new AcGePoint3d(0, 0, 0)
    viewport.viewHeight = 80
    db.tables.blockTable.getIdAt(paperId)!.appendEntity(viewport)

    const fit = jest.spyOn(pageLayout, 'computeFitToLayoutPaper')
    await lastPageSize(db, { blockId: paperId, paperSpaceArea: 'extents' })
    const bbox = fit.mock.calls[0]![0]
    expect(bbox.min.x).toBeCloseTo(100, 3)
    expect(bbox.max.x).toBeCloseTo(500, 3)
    expect(bbox.min.y).toBeCloseTo(100, 3)
    expect(bbox.max.y).toBeCloseTo(300, 3)
  })

  it('plots the sheet by default', async () => {
    const { db, paperId } = createLayoutDb()
    const fit = jest.spyOn(pageLayout, 'computeFitToLayoutPaper')
    await lastPageSize(db, { blockId: paperId })
    expect(fit).not.toHaveBeenCalled()
  })

  it('falls back to the sheet when an extents layout is empty', async () => {
    const { db, paperId } = createLayoutDb({ paperLine: false })
    const size = await lastPageSize(db, {
      blockId: paperId,
      paperSpaceArea: 'extents'
    })
    expect(size.width).toBeCloseTo(210 * MM, 3)
    expect(size.height).toBeCloseTo(297 * MM, 3)
  })

  it.each(['all', 'current'] as const)(
    'turns every page to the requested orientation (%s)',
    async layouts => {
      const { db, paperId } = createLayoutDb()
      for (const orientation of ['landscape', 'portrait'] as const) {
        const target = layouts === 'current' ? { blockId: paperId } : {}
        const bytes = await exportDatabaseToPdf(db, {
          layouts,
          ...target,
          orientation
        })
        const doc = await PDFDocument.load(bytes)
        for (const page of doc.getPages()) {
          const { width, height } = page.getSize()
          expect(width > height).toBe(orientation === 'landscape')
        }
      }
    }
  )
})
