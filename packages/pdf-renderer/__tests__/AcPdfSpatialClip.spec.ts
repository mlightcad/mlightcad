import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLine,
  acdbSetBlockReferenceSpatialFilter,
  AcGeBox2d,
  AcGeMatrix3d,
  AcGePoint3d
} from '@mlightcad/data-model'
import { PDFDocument } from 'pdf-lib'

import { AcPdfContentWriter } from '../src/pdf/AcPdfContentWriter'
import { AcPdfEntity } from '../src/renderer/AcPdfEntity'
import { AcPdfRenderer } from '../src/renderer/AcPdfRenderer'
import { collectBlockRoots } from '../src/viewport/AcPdfPaperSpaceExport'
import { AcPdfViewportContent } from '../src/viewport/AcPdfViewportContent'

describe('AcPdfEntity spatialClip (XCLIP)', () => {
  it('AcPdfViewportContent.paintFramingBox stays on the paper clip frame', () => {
    const model = new AcPdfEntity()
    model.box.min.set(0, 0)
    model.box.max.set(1e6, 1e6)
    model.addOp({
      kind: 'stroke',
      points: [0, 0, 1e6, 1e6],
      style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
    })
    const paper = new AcGeBox2d()
    paper.min.set(100, 200)
    paper.max.set(500, 600)
    const vp = new AcPdfViewportContent([model], new AcGeMatrix3d(), paper)
    const frame = vp.paintFramingBox()
    expect(frame.min.x).toBeCloseTo(100)
    expect(frame.min.y).toBeCloseTo(200)
    expect(frame.max.x).toBeCloseTo(500)
    expect(frame.max.y).toBeCloseTo(600)
  })

  it('paintFramingBox uses draw-op bounds when entity.box is inflated', () => {
    // Mirrors 问题四: maintained AABB spans multi-km after INSERT matrix
    // leftovers, but painted strokes sit on the real sheet.
    const entity = new AcPdfEntity()
    entity.box.min.set(-100000, -1000000)
    entity.box.max.set(400000, 3500000)
    entity.addOp({
      kind: 'stroke',
      points: [359000, 3527000, 373000, 3542000],
      style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
    })
    const paint = entity.paintFramingBox()
    expect(paint.min.x).toBeCloseTo(359000)
    expect(paint.min.y).toBeCloseTo(3527000)
    expect(paint.max.x).toBeCloseTo(373000)
    expect(paint.max.y).toBeCloseTo(3542000)
    expect(entity.framingBox().min.x).toBeCloseTo(-100000)
  })

  it('shrinks framingBox to the keep-interior XCLIP AABB', () => {
    const insert = new AcPdfEntity()
    insert.entityType = 'INSERT'
    insert.applyMatrix(new AcGeMatrix3d().makeTranslation(100, 200, 0))
    insert.userData = {
      spatialClip: {
        points: [
          { x: 0, y: 0, z: 0 },
          { x: 50, y: 0, z: 0 },
          { x: 50, y: 40, z: 0 },
          { x: 0, y: 40, z: 0 }
        ],
        displayBoundary: true
      }
    }
    // Full unclipped INSERT geometry AABB (already in parent space via applyMatrix
    // on empty box — set world extents explicitly after transform).
    insert.box.min.set(0, 0)
    insert.box.max.set(5000, 4000)

    const frame = insert.framingBox()
    expect(frame.min.x).toBeCloseTo(100)
    expect(frame.min.y).toBeCloseTo(200)
    expect(frame.max.x).toBeCloseTo(150)
    expect(frame.max.y).toBeCloseTo(240)
    // Geometry box stays full so paint still walks children; only framing shrinks.
    expect(insert.box.max.x).toBeCloseTo(5000)
    const clip = insert.keepInteriorClipWorldBox()
    expect(clip).toBeDefined()
    expect(clip!.min.x).toBeCloseTo(100)
    expect(clip!.min.y).toBeCloseTo(200)
    expect(clip!.max.x).toBeCloseTo(150)
    expect(clip!.max.y).toBeCloseTo(240)
  })

  it('installs a polygonal clip from userData.spatialClip before painting children', () => {
    const insert = new AcPdfEntity()
    insert.entityType = 'INSERT'
    insert.insertName = 'CLIPPED'
    insert.applyMatrix(new AcGeMatrix3d().makeTranslation(100, 200, 0))
    insert.userData = {
      spatialClip: {
        points: [
          { x: 0, y: 0, z: 0 },
          { x: 10, y: 0, z: 0 },
          { x: 10, y: 5, z: 0 },
          { x: 0, y: 5, z: 0 }
        ],
        displayBoundary: true
      }
    }

    const child = new AcPdfEntity()
    child.addOp({
      kind: 'stroke',
      points: [-50, 0, 50, 0],
      style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
    })
    insert.addChild(child)

    const writer = {
      beginOcg: jest.fn(),
      endMarked: jest.fn(),
      beginEntity: jest.fn(),
      beginActualText: jest.fn(),
      save: jest.fn(),
      restore: jest.fn(),
      clipRect: jest.fn(),
      clipPolygon: jest.fn(),
      drawOps: jest.fn()
    }
    const childPaint = jest.spyOn(child, 'paint')

    insert.paint({ writer: writer as never })

    expect(writer.save).toHaveBeenCalledTimes(1)
    expect(writer.clipPolygon).toHaveBeenCalledTimes(1)
    const [points, options] = writer.clipPolygon.mock.calls[0]
    // Block-local clip mapped through INSERT translation.
    expect(points).toEqual([
      { x: 100, y: 200 },
      { x: 110, y: 200 },
      { x: 110, y: 205 },
      { x: 100, y: 205 }
    ])
    expect(options).toEqual({ inverted: false })
    expect(childPaint).toHaveBeenCalledTimes(1)
    expect(writer.restore).toHaveBeenCalledTimes(1)
  })

  it('passes inverted flag through to clipPolygon', () => {
    const insert = new AcPdfEntity()
    insert.entityType = 'INSERT'
    insert.userData = {
      spatialClip: {
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 }
        ],
        inverted: true
      }
    }
    const writer = {
      beginOcg: jest.fn(),
      endMarked: jest.fn(),
      beginEntity: jest.fn(),
      beginActualText: jest.fn(),
      save: jest.fn(),
      restore: jest.fn(),
      clipRect: jest.fn(),
      clipPolygon: jest.fn(),
      drawOps: jest.fn()
    }

    insert.paint({ writer: writer as never })

    expect(writer.clipPolygon).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ inverted: true })
    )
  })
})

describe('XCLIP of block references that share a block', () => {
  type Clip = [number, number, number, number]
  let db: AcDbDatabase

  beforeEach(() => {
    db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
    block('PART').appendEntity(
      new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(20, 20, 0))
    )
  })

  function block(name: string) {
    const record = new AcDbBlockTableRecord()
    record.name = name
    db.tables.blockTable.add(record)
    return record
  }

  /** Inserts `name` at `x`. `clip` is x1, y1, x2, y2 in the owner's space. */
  function insert(
    owner: AcDbBlockTableRecord,
    name: string,
    x: number,
    clip?: Clip
  ) {
    const reference = new AcDbBlockReference(name)
    reference.position = new AcGePoint3d(x, 0, 0)
    owner.appendEntity(reference)
    if (clip) {
      acdbSetBlockReferenceSpatialFilter(reference, {
        vertices: [
          { x: clip[0], y: clip[1] },
          { x: clip[2], y: clip[3] }
        ]
      })
    }
  }

  const clipOf = (entity: AcPdfEntity | undefined): Clip | undefined => {
    const box = entity?.keepInteriorClipWorldBox()
    return box && [box.min.x, box.min.y, box.max.x, box.max.y]
  }

  const collect = () =>
    collectBlockRoots(db.tables.blockTable.modelSpace, new AcPdfRenderer())

  it('clips every insert with its own boundary only', async () => {
    const model = db.tables.blockTable.modelSpace
    insert(model, 'PART', 0)
    insert(model, 'PART', 30, [30, 0, 40, 20])
    insert(model, 'PART', 60, [60, 10, 80, 20])
    insert(model, 'PART', 90)

    expect((await collect()).map(clipOf)).toEqual([
      undefined,
      [30, 0, 40, 20],
      [60, 10, 80, 20],
      undefined
    ])
  })

  it('does not clip later inserts when the first one is clipped', async () => {
    const model = db.tables.blockTable.modelSpace
    insert(model, 'PART', 0, [0, 0, 10, 20])
    insert(model, 'PART', 30)

    expect((await collect()).map(clipOf)).toEqual([[0, 0, 10, 20], undefined])
  })

  it('keeps the clip of a nested insert in every copy of its parent', async () => {
    const model = db.tables.blockTable.modelSpace
    const parent = block('PARENT')
    insert(parent, 'PART', 0, [0, 0, 10, 20])
    insert(parent, 'PART', 30)
    insert(model, 'PARENT', 0)
    insert(model, 'PARENT', 100)
    insert(model, 'PART', 200)

    const roots = await collect()
    expect(roots.map(clipOf)).toEqual([undefined, undefined, undefined])
    for (const root of roots.slice(0, 2)) {
      expect(clipOf(root.childAt(0))).toEqual([0, 0, 10, 20])
      expect(clipOf(root.childAt(1))).toBeUndefined()
    }
  })
})

describe('AcPdfEntity.fastDeepClone userData', () => {
  it('copies the data of the template but does not share it', () => {
    const template = new AcPdfEntity()
    template.userData = { blockCacheKey: 'PART' }
    const child = new AcPdfEntity()
    child.userData = { annotationScale: { drawnScaleFactor: 1 } }
    template.addChild(child)

    const first = template.fastDeepClone()
    const second = template.fastDeepClone()
    Object.assign(first.userData, { annotationScale: { drawnScaleFactor: 2 } })
    Object.assign(first.childAt(0)!.userData, { annotationScale: undefined })

    for (const entity of [template, second]) {
      expect(entity.userData).toEqual({ blockCacheKey: 'PART' })
      expect(entity.childAt(0)!.userData).toEqual({
        annotationScale: { drawnScaleFactor: 1 }
      })
    }
    expect(first.userData).toEqual({
      blockCacheKey: 'PART',
      annotationScale: { drawnScaleFactor: 2 }
    })
  })
})

describe('AcPdfContentWriter.clipPolygon', () => {
  it('emits a nonzero winding clip path', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([100, 100])
    const writer = new AcPdfContentWriter(page, doc)
    writer.save()
    writer.clipPolygon([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
      { x: 0, y: 5 }
    ])
    writer.restore()
    writer.flushToPage(page)

    const bytes = await doc.save()
    const text = Buffer.from(bytes).toString('latin1')
    expect(text).toMatch(/0 0 m 10 0 l 10 5 l 0 5 l h W n/)
  })

  it('emits even-odd outer+hole for inverted clips', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([100, 100])
    const writer = new AcPdfContentWriter(page, doc)
    writer.clipPolygon(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 5 },
        { x: 0, y: 5 }
      ],
      { inverted: true }
    )
    writer.flushToPage(page)

    const bytes = await doc.save()
    const text = Buffer.from(bytes).toString('latin1')
    expect(text).toMatch(/W\* n/)
    expect(text).toMatch(/1e\+08|100000000/)
  })
})
