import {
  AcDbDatabase,
  AcDbRay,
  AcDbXline,
  AcGeBox2d,
  AcGeMatrix3d,
  AcGePoint3d,
  acdbHostApplicationServices
} from '@mlightcad/data-model'
import { PDFDocument } from 'pdf-lib'

import { AcPdfDocumentWriter } from '../src/pdf/AcPdfDocumentWriter'
import {
  computePageLayout,
  PDF_PAGE_PADDING_FRACTION
} from '../src/pdf/AcPdfPageLayout'
import { AcPdfEntity } from '../src/renderer/AcPdfEntity'
import { AcPdfRenderer } from '../src/renderer/AcPdfRenderer'
import { attachPdfEntityMeta } from '../src/viewport/AcPdfPaperSpaceExport'

function entityWithBox(minX: number, minY: number, maxX: number, maxY: number) {
  const entity = new AcPdfEntity()
  entity.box.min.set(minX, minY)
  entity.box.max.set(maxX, maxY)
  entity.addOp({
    kind: 'stroke',
    points: [
      { x: minX, y: minY },
      { x: maxX, y: maxY }
    ],
    style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
  })
  return entity
}

function withFitSlack(box: {
  min: { x: number; y: number }
  max: { x: number; y: number }
}) {
  const out = new AcGeBox2d()
  out.min.set(box.min.x, box.min.y)
  out.max.set(box.max.x, box.max.y)
  const w = Math.max(out.max.x - out.min.x, 0)
  const h = Math.max(out.max.y - out.min.y, 0)
  const fraction = PDF_PAGE_PADDING_FRACTION
  out.min.x -= w * fraction
  out.max.x += w * fraction
  out.min.y -= h * fraction
  out.max.y += h * fraction
  return out
}

function drawRayXline() {
  const db = new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  const renderer = new AcPdfRenderer()

  const ray = new AcDbRay()
  ray.basePoint = new AcGePoint3d(10, 0.6, 0)
  ray.unitDir = new AcGePoint3d(0.9998, 0.02, 0)
  db.tables.blockTable.modelSpace.appendEntity(ray)
  const rayDrawable = ray.worldDraw(renderer) as AcPdfEntity
  attachPdfEntityMeta(rayDrawable, ray, ray.type)

  const xline = new AcDbXline()
  xline.basePoint = new AcGePoint3d(10, 0.14, 0)
  xline.unitDir = new AcGePoint3d(1, 0, 0)
  db.tables.blockTable.modelSpace.appendEntity(xline)
  const xlineDrawable = xline.worldDraw(renderer) as AcPdfEntity
  attachPdfEntityMeta(xlineDrawable, xline, xline.type)

  return { ray, rayDrawable, xline, xlineDrawable }
}

describe('PDF framing excludes drawn RAY/XLINE', () => {
  it('attachPdfEntityMeta tags worldDraw results as Ray/Xline', () => {
    const { ray, rayDrawable, xlineDrawable } = drawRayXline()
    expect(ray.type).toBe('Ray')
    expect(rayDrawable.entityType).toBe('Ray')
    expect(xlineDrawable.entityType).toBe('Xline')
    // Framing omits ±1e6 display stubs (still painted for visibility).
    expect(rayDrawable.paintFramingBox().isEmpty()).toBe(true)
    expect(xlineDrawable.paintFramingBox().isEmpty()).toBe(true)
  })

  it('frames the finite site when real RAY/XLINE drawables are present', async () => {
    const site = entityWithBox(0, 0, 100, 80)
    const { rayDrawable, xlineDrawable } = drawRayXline()
    const expected = computePageLayout(withFitSlack(site.box), { insunits: 4 })

    for (const frameMode of ['cluster', 'union'] as const) {
      const bytes = await AcPdfDocumentWriter.write(
        [site, rayDrawable, xlineDrawable],
        {
          insunits: 4,
          background: 'none',
          frameMode
        }
      )
      const doc = await PDFDocument.load(bytes)
      const size = doc.getPages()[0].getSize()
      expect(size.width).toBeCloseTo(expected.pageWidth, 0)
      expect(size.height).toBeCloseTo(expected.pageHeight, 0)
    }
  })

  it('excludes ±1e6 stub nested under an untyped INSERT child', async () => {
    // makeall-plus *U47: anonymous block keeps a two-point 1e6 stroke without
    // entityType Ray/Xline — aspect ~6.7 so the span+aspect heuristic misses it.
    const site = entityWithBox(0, 0, 100, 80)
    const insert = new AcPdfEntity()
    insert.entityType = 'INSERT'
    insert.insertName = '*U47'
    const child = new AcPdfEntity()
    child.entityType = ''
    child.addOp({
      kind: 'stroke',
      points: [
        { x: 32.2, y: 13.5 },
        { x: 988968.5528682972, y: -148326.95293024494 }
      ],
      style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
    })
    insert.addChild(child)

    expect(insert.paintFramingBox().isEmpty()).toBe(true)

    const expected = computePageLayout(withFitSlack(site.box), { insunits: 4 })
    for (const frameMode of ['cluster', 'union'] as const) {
      const bytes = await AcPdfDocumentWriter.write([site, insert], {
        insunits: 4,
        background: 'none',
        frameMode
      })
      const doc = await PDFDocument.load(bytes)
      const size = doc.getPages()[0].getSize()
      expect(size.width).toBeCloseTo(expected.pageWidth, 0)
      expect(size.height).toBeCloseTo(expected.pageHeight, 0)
    }
  })

  it('excludes local ±1e6 stubs under a scaled INSERT', async () => {
    // Block-local Ray length stays 1e6; INSERT scale 0.5 makes world span 5e5,
    // which can miss span+aspect heuristics when aspect is moderate.
    const site = entityWithBox(0, 0, 100, 80)
    const insert = new AcPdfEntity()
    insert.entityType = 'INSERT'
    insert.insertName = '*U_SCALE'
    insert.applyMatrix(new AcGeMatrix3d().makeScale(0.5, 0.5, 1))
    const child = new AcPdfEntity()
    child.entityType = ''
    child.addOp({
      kind: 'stroke',
      points: [
        { x: 0, y: 0 },
        { x: 1e6, y: 0 }
      ],
      style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
    })
    insert.addChild(child)

    expect(insert.paintFramingBox().isEmpty()).toBe(true)

    const expected = computePageLayout(withFitSlack(site.box), { insunits: 4 })
    const bytes = await AcPdfDocumentWriter.write([site, insert], {
      insunits: 4,
      background: 'none',
      frameMode: 'union'
    })
    const doc = await PDFDocument.load(bytes)
    const size = doc.getPages()[0].getSize()
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('still frames the site when Model-tab force-fit paper is used', async () => {
    const site = entityWithBox(0, 0, 100, 80)
    const { rayDrawable } = drawRayXline()

    const bytes = await AcPdfDocumentWriter.write([site, rayDrawable], {
      insunits: 4,
      background: 'none',
      frameMode: 'cluster',
      forceFitLayoutPaper: true,
      layoutPlot: {
        widthMm: 210,
        heightMm: 297,
        paperUnits: 'mm',
        rotation: 0
      }
    })
    const doc = await PDFDocument.load(bytes)
    const size = doc.getPages()[0].getSize()
    // Portrait A4-ish; must not collapse to a needle from the RAY stub.
    expect(size.width / size.height).toBeGreaterThan(0.5)
    expect(size.width / size.height).toBeLessThan(1.5)
    expect(size.width).toBeGreaterThan(400)
  })
})
