import {
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbHatch,
  AcDbHatchPatternType,
  AcDbLine,
  AcDbViewport,
  AcGeBox2d,
  AcGeLine2d,
  AcGeLoop2d,
  AcGeMatrix3d,
  AcGePoint2d,
  AcGePoint3d
} from '@mlightcad/data-model'

import { AcPdfDocumentWriter } from '../src/pdf/AcPdfDocumentWriter'
import { AcPdfEntity } from '../src/renderer/AcPdfEntity'
import { AcPdfGroup } from '../src/renderer/AcPdfGroup'
import { AcPdfRenderer } from '../src/renderer/AcPdfRenderer'
import { collectBlockRoots } from '../src/viewport/AcPdfPaperSpaceExport'
import { AcPdfViewportContent } from '../src/viewport/AcPdfViewportContent'

function stroked(label: string, drawOrder: number): AcPdfEntity {
  const entity = new AcPdfEntity()
  entity.drawOrder = drawOrder
  entity.box.min.set(0, 0)
  entity.box.max.set(1, 1)
  entity.addOp({
    kind: 'stroke',
    points: [0, 0, 1, 1],
    style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
  })
  entity.userData = { label }
  return entity
}

function paintOrder(root: AcPdfEntity): string[] {
  const order: string[] = []
  const visit = (entity: AcPdfEntity) => {
    const label = (entity.userData as { label?: string }).label
    if (label) order.push(label)
    for (let i = 0; i < entity.childCount; i++) {
      const child = entity.childAt(i)
      if (child) visit(child)
    }
  }
  const original = AcPdfEntity.prototype.paint
  AcPdfEntity.prototype.paint = function (this: AcPdfEntity, writerOrCtx) {
    const label = (this.userData as { label?: string }).label
    if (label) order.push(label)
    return original.call(this, writerOrCtx)
  }
  try {
    root.paint({
      drawOp() {},
      drawOps() {},
      save() {},
      restore() {},
      clipRect() {},
      clipPolygon() {},
      beginOcg() {},
      beginEntity() {},
      beginActualText() {},
      endMarked() {}
    } as never)
  } finally {
    AcPdfEntity.prototype.paint = original
  }
  void visit
  return order
}

describe('PDF draw order', () => {
  it('keeps an INSERT on the ordinary entity tier when it contains a hatch', () => {
    const hatch = stroked('hatch', -1)
    const line = stroked('line', 0)
    const group = new AcPdfGroup([hatch, line])
    expect(group.drawOrder).toBe(0)
  })

  it('paints hatch children of a block before later linework', () => {
    const line = stroked('line', 0)
    const hatch = stroked('hatch', -1)
    const group = new AcPdfGroup([line, hatch])
    expect(paintOrder(group)).toEqual(['hatch', 'line'])
  })

  it('paints viewport model roots in the same draw-order as the model page', async () => {
    const line = stroked('line', 0)
    const hatch = stroked('hatch', -1)
    const paperBox = new AcGeBox2d()
    paperBox.min.set(0, 0)
    paperBox.max.set(10, 10)
    const viewport = new AcPdfViewportContent(
      [line, hatch],
      new AcGeMatrix3d(),
      paperBox
    )
    expect(paintOrder(viewport)).toEqual(['hatch', 'line'])

    const bytes = await AcPdfDocumentWriter.write([line, hatch], {
      insunits: 4,
      background: 'none'
    })
    expect(bytes.byteLength).toBeGreaterThan(0)
  })

  it('orders model-space hatches and lines according to SORTENTSTABLE', async () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    const ms = db.tables.blockTable.modelSpace

    const line = new AcDbLine(
      new AcGePoint3d(0, 0, 0),
      new AcGePoint3d(10, 10, 0)
    )
    ms.appendEntity(line)

    const hatch = new AcDbHatch()
    hatch.database = db
    hatch.isSolidFill = true
    hatch.patternType = AcDbHatchPatternType.Predefined
    hatch.patternName = 'SOLID'
    const loop = new AcGeLoop2d([
      new AcGeLine2d(new AcGePoint2d(0, 0), new AcGePoint2d(10, 0)),
      new AcGeLine2d(new AcGePoint2d(10, 0), new AcGePoint2d(10, 10)),
      new AcGeLine2d(new AcGePoint2d(10, 10), new AcGePoint2d(0, 10)),
      new AcGeLine2d(new AcGePoint2d(0, 10), new AcGePoint2d(0, 0))
    ])
    hatch.add(loop)
    ms.appendEntity(hatch)

    const renderer = new AcPdfRenderer()
    renderer.context.database = db

    // Default creation order: line first, then hatch on top (no -1 tier).
    const naturalRoots = await collectBlockRoots(ms, renderer)
    expect(naturalRoots.map(r => r.objectId)).toEqual([
      line.objectId,
      hatch.objectId
    ])

    // Send hatch behind boundary via SORTENTSTABLE.
    const sortents = ms.getSortentsTable(true)!
    sortents.moveBelow([hatch.objectId], [line.objectId])
    const reorderedRoots = await collectBlockRoots(ms, renderer)
    expect(reorderedRoots.map(r => r.objectId)).toEqual([
      hatch.objectId,
      line.objectId
    ])
  })

  it('interleaves paper-space viewports with paper entities in SORTENTSTABLE order', async () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    const paper = new AcDbBlockTableRecord()
    paper.name = '*Paper_Space_DrawOrderTest'
    db.tables.blockTable.add(paper)

    const viewport = new AcDbViewport()
    viewport.number = 2
    viewport.centerPoint = new AcGePoint3d(50, 50, 0)
    viewport.width = 80
    viewport.height = 60
    paper.appendEntity(viewport)

    const titleLine = new AcDbLine(
      new AcGePoint3d(0, 0, 0),
      new AcGePoint3d(100, 0, 0)
    )
    paper.appendEntity(titleLine)

    const sheetBackdrop = new AcDbLine(
      new AcGePoint3d(0, 100, 0),
      new AcGePoint3d(100, 100, 0)
    )
    paper.appendEntity(sheetBackdrop)

    // Send sheetBackdrop behind the viewport while keeping titleLine in front.
    const sortents = paper.getSortentsTable(true)!
    sortents.moveBelow([sheetBackdrop.objectId], [viewport.objectId])

    const vpContent = stroked('vp-content', 0)
    vpContent.objectId = viewport.objectId
    const renderer = new AcPdfRenderer()
    renderer.context.database = db
    const roots = await collectBlockRoots(paper, renderer, {
      resolveViewport: vp =>
        vp.objectId === viewport.objectId ? [vpContent] : []
    })

    expect(roots.map(r => r.objectId)).toEqual([
      sheetBackdrop.objectId,
      viewport.objectId,
      titleLine.objectId
    ])
  })
})
