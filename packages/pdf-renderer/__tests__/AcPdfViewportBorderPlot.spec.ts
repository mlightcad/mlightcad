import {
  AcDbBlockTableRecord,
  AcDbCircle,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLayerTableRecord,
  AcDbLayout,
  AcDbLine,
  AcDbViewport,
  AcGePoint3d
} from '@mlightcad/data-model'
import pako from 'pako'
import { PDFDocument, PDFRawStream } from 'pdf-lib'

import { exportDatabaseToPdf } from '../src/AcPdfExport'
import { pdfEntityText } from '../src/pdf/AcPdfMarkedContent'
import { AcPdfRenderer } from '../src/renderer/AcPdfRenderer'
import { buildViewportModelContent } from '../src/viewport/AcPdfPaperSpaceExport'

function createPaperViewport(db: AcDbDatabase) {
  const paper = new AcDbBlockTableRecord()
  paper.name = '*Paper_Space0'
  db.tables.blockTable.add(paper)
  const viewport = new AcDbViewport()
  viewport.number = 2
  viewport.centerPoint = new AcGePoint3d(100, 80, 0)
  viewport.width = 200
  viewport.height = 160
  viewport.viewCenter = new AcGePoint3d(0, 0, 0)
  viewport.viewHeight = 80
  paper.appendEntity(viewport)
  return { paper, viewport }
}

async function pdfStreamsContain(
  bytes: Uint8Array,
  marker: string
): Promise<boolean> {
  const doc = await PDFDocument.load(bytes)
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue
    let text: string
    try {
      text = new TextDecoder('latin1').decode(pako.inflate(obj.contents))
    } catch {
      text = new TextDecoder('latin1').decode(obj.contents)
    }
    if (text.includes(marker)) return true
  }
  return false
}

describe('buildViewportModelContent plot borders', () => {
  it('omits rectangular borders unless plotViewportBorders is true', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    acdbHostApplicationServices().workingDatabase = db
    const { viewport } = createPaperViewport(db)
    const renderer = new AcPdfRenderer()
    renderer.context.database = db

    const hidden = buildViewportModelContent(viewport, () => [], renderer, {
      plotViewportBorders: false
    })
    expect(hidden?.border).toBeUndefined()
    expect(hidden?.content).toBeDefined()

    const plotted = buildViewportModelContent(viewport, () => [], renderer, {
      plotViewportBorders: true
    })
    expect(plotted?.border).toBeDefined()
  })

  it('does not synthesize a rectangle for a VPCLIP viewport', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    acdbHostApplicationServices().workingDatabase = db
    const { paper, viewport } = createPaperViewport(db)
    const circle = new AcDbCircle(new AcGePoint3d(100, 80, 0), 40)
    paper.appendEntity(circle)
    viewport.clippingBoundaryId = circle.objectId
    viewport.statusBitFlags = 65536

    const renderer = new AcPdfRenderer()
    renderer.context.database = db
    const built = buildViewportModelContent(viewport, () => [], renderer, {
      plotViewportBorders: true
    })
    expect(built?.border).toBeUndefined()
    expect(built?.content).toBeDefined()
  })

  it('omits the rectangular border when the viewport layer is not plottable', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    acdbHostApplicationServices().workingDatabase = db
    const layer = new AcDbLayerTableRecord({ name: 'VPORT' })
    layer.isPlottable = false
    db.tables.layerTable.add(layer)
    ;(db as unknown as { _drawNoPlotLayers: boolean })._drawNoPlotLayers = false
    const { viewport } = createPaperViewport(db)
    viewport.layer = 'VPORT'
    const renderer = new AcPdfRenderer()
    renderer.context.database = db
    const built = buildViewportModelContent(viewport, () => [], renderer, {
      plotViewportBorders: true
    })
    expect(built?.border).toBeUndefined()
    expect(built?.content).toBeDefined()
  })

  it('hides model content when the viewport is off', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    acdbHostApplicationServices().workingDatabase = db
    const { viewport } = createPaperViewport(db)
    viewport.statusBitFlags = 131072
    const renderer = new AcPdfRenderer()
    renderer.context.database = db
    const built = buildViewportModelContent(viewport, () => [], renderer, {
      plotViewportBorders: true
    })
    expect(built?.content).toBeUndefined()
    expect(built?.border).toBeDefined()
  })
})

describe('paper-space PDF export invisible viewports', () => {
  it('omits model content for entity-invisible viewports', async () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    acdbHostApplicationServices().workingDatabase = db
    db.tables.blockTable.modelSpace.appendEntity(
      new AcDbLine(new AcGePoint3d(-40, 0, 0), new AcGePoint3d(40, 0, 0))
    )
    const { paper, viewport } = createPaperViewport(db)
    viewport.visibility = false
    const layout = new AcDbLayout()
    layout.layoutName = 'Layout1'
    layout.blockTableRecordId = paper.objectId
    db.objects.layout.setAt(layout.layoutName, layout)

    const bytes = await exportDatabaseToPdf(db, {
      layouts: 'current',
      blockId: paper.objectId,
      embedEntityMarkedContent: true
    })
    expect(
      await pdfStreamsContain(bytes, pdfEntityText('VIEWPORT_CONTENT') ?? '')
    ).toBe(false)
  })
})
