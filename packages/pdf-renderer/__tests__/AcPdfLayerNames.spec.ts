import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLayerTableRecord,
  AcDbLayout,
  AcDbLine,
  AcDbViewport,
  AcGePoint3d
} from '@mlightcad/data-model'
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString
} from 'pdf-lib'

import { exportDatabaseToPdf } from '../src/AcPdfExport'
import type { AcPdfExportOptions } from '../src/AcPdfExportOptions'

function createDb() {
  const db = new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  if (!db.objects.layout.getAt('Model')) {
    const layout = new AcDbLayout()
    layout.layoutName = 'Model'
    layout.tabOrder = 0
    layout.blockTableRecordId = db.tables.blockTable.modelSpace.objectId
    db.objects.layout.setAt(layout.layoutName, layout)
    db.tables.blockTable.modelSpace.layoutId = layout.objectId
  }
  return db
}

function addLayer(
  db: AcDbDatabase,
  name: string,
  flags: { frozen?: boolean; off?: boolean } = {}
) {
  const layer = new AcDbLayerTableRecord({ name })
  layer.isFrozen = flags.frozen === true
  layer.isOff = flags.off === true
  db.tables.layerTable.add(layer)
  return layer
}

function addLine(block: AcDbBlockTableRecord, layer: string, x = 0) {
  const line = new AcDbLine(new AcGePoint3d(x, 0, 0), new AcGePoint3d(x, 10, 0))
  line.layer = layer
  block.appendEntity(line)
  return line
}

async function inspect(db: AcDbDatabase, options: AcPdfExportOptions = {}) {
  const doc = await PDFDocument.load(await exportDatabaseToPdf(db, options))
  const oc = doc.catalog.lookup(PDFName.of('OCProperties'), PDFDict)
  const config = oc.lookup(PDFName.of('D'), PDFDict)
  const off = config.lookupMaybe(PDFName.of('OFF'), PDFArray)
  const offRefs = new Set(off ? off.asArray().map(String) : [])
  const layers: { name: string; off: boolean }[] = []
  for (const ref of oc.lookup(PDFName.of('OCGs'), PDFArray).asArray()) {
    const dict = doc.context.lookup(ref, PDFDict)
    layers.push({
      name: dict
        .lookup(PDFName.of('Name'), PDFString, PDFHexString)
        .decodeText(),
      off: offRefs.has(String(ref))
    })
  }
  const pages = doc.getPages().map(page => {
    const props = page.node
      .Resources()!
      .lookupMaybe(PDFName.of('Properties'), PDFDict)
    const contents = page.node.Contents()
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map(ref => doc.context.lookup(ref))
        : [contents]
    let content = ''
    for (const stream of streams) {
      if (stream instanceof PDFRawStream) {
        content += Buffer.from(decodePDFRawStream(stream).decode()).toString(
          'latin1'
        )
      }
    }
    const painted: string[] = []
    const stack: (string | undefined)[] = []
    for (const line of content.split('\n')) {
      const match = /^\/OC \/(\S+) BDC$/.exec(line)
      if (match) {
        const dict = props!.lookup(PDFName.of(match[1]), PDFDict)
        stack.push(
          dict.lookup(PDFName.of('Name'), PDFString, PDFHexString).decodeText()
        )
      } else if (line.endsWith(' BDC') || line.endsWith(' BMC')) {
        stack.push(undefined)
      } else if (line === 'EMC') {
        stack.pop()
      } else if (line === 'S') {
        const layer = [...stack].reverse().find(name => name !== undefined)
        if (layer !== undefined) painted.push(layer)
      }
    }
    return {
      painted,
      resources: props ? props.keys().map(key => key.decodeText()) : []
    }
  })
  return { layers, pages }
}

describe('PDF export layer names', () => {
  it.each<AcPdfExportOptions['layouts']>(['current', 'all'])(
    'uses one PDF layer per AutoCAD layer regardless of case (%s)',
    async layouts => {
      const db = createDb()
      const model = db.tables.blockTable.modelSpace
      addLayer(db, 'Walls')
      addLayer(db, 'Frozen Layer', { frozen: true })
      addLayer(db, 'OffLayer', { off: true })
      addLayer(db, 'Étage')

      // The first reference deliberately differs from the layer table.
      addLine(model, 'WALLS', 1)
      addLine(model, 'Walls', 2)
      addLine(model, ' walls ', 3)
      addLine(model, 'frozen layer', 4)
      addLine(model, 'Frozen Layer', 5)
      addLine(model, 'OFFLAYER', 6)
      addLine(model, 'étage', 7)
      addLine(model, '0', 8)
      addLine(model, ' 0 ', 9)

      const block = new AcDbBlockTableRecord()
      block.name = 'PART'
      db.tables.blockTable.add(block)
      addLine(block, '0', 10)
      addLine(block, 'walls', 11)
      for (const layer of ['wAlLs', 'FROZEN LAYER']) {
        const insert = new AcDbBlockReference('PART')
        insert.layer = layer
        model.appendEntity(insert)
      }

      const result = await inspect(db, { layouts })
      expect(result.layers).toEqual([
        { name: 'Walls', off: false },
        { name: 'Frozen Layer', off: true },
        { name: 'Étage', off: false },
        { name: '0', off: false }
      ])
      expect(result.pages[0].painted).toEqual([
        'Walls',
        'Walls',
        'Walls',
        'Frozen Layer',
        'Frozen Layer',
        'Étage',
        '0',
        '0',
        'Walls',
        'Walls',
        'Frozen Layer',
        'Walls'
      ])
      // Exporting must not rewrite the source drawing.
      expect([...model.newIterator()][0].layer).toBe('WALLS')
    }
  )

  it('applies viewport freezes and paper-space visibility to case variants', async () => {
    const db = createDb()
    const model = db.tables.blockTable.modelSpace
    const frozen = addLayer(db, 'VpFrozen')
    addLayer(db, 'Keep')
    addLayer(db, 'Hidden', { off: true })
    addLine(model, 'vpfrozen', 1)
    addLine(model, 'KEEP', 2)

    const paper = new AcDbBlockTableRecord()
    paper.name = '*Paper_Space0'
    db.tables.blockTable.add(paper)
    const viewport = new AcDbViewport()
    viewport.layer = 'keep'
    viewport.centerPoint = new AcGePoint3d(100, 80, 0)
    viewport.width = 200
    viewport.height = 160
    viewport.viewCenter = new AcGePoint3d(0, 0, 0)
    viewport.viewHeight = 80
    viewport.viewTarget = new AcGePoint3d(0, 0, 0)
    viewport.frozenLayerIds = [frozen.objectId]
    paper.appendEntity(viewport)
    addLine(paper, 'hidden', 3)
    addLine(paper, 'VPFROZEN', 4)

    const layout = new AcDbLayout()
    layout.layoutName = 'Layout1'
    layout.tabOrder = 1
    layout.blockTableRecordId = paper.objectId
    db.objects.layout.setAt(layout.layoutName, layout)

    const result = await inspect(db, { blockId: paper.objectId })
    expect(result.pages[0].painted).toEqual(['Keep', 'VpFrozen'])
    // Viewport content itself is wrapped in the default layer 0.
    expect(result.layers.map(layer => layer.name).sort()).toEqual([
      '0',
      'Keep',
      'VpFrozen'
    ])
  })

  it('keeps long AutoCAD layer names within the PDF name limit', async () => {
    const db = createDb()
    const model = db.tables.blockTable.modelSpace
    const boundary = 'B'.repeat(123)
    const long1 = 'A'.repeat(254) + 'X'
    const long2 = 'A'.repeat(254) + 'Y'
    addLayer(db, boundary)
    addLayer(db, long1)
    addLayer(db, long2, { frozen: true })
    for (const name of ['0', boundary, long1, long2]) {
      addLine(model, name)
    }

    const result = await inspect(db)
    expect(result.layers).toEqual([
      { name: '0', off: false },
      { name: boundary, off: false },
      { name: long1, off: false },
      { name: long2, off: true }
    ])
    expect(result.pages[0].painted).toEqual(['0', boundary, long1, long2])
    expect(result.pages[0].resources).toContain(`lyr_${boundary}`)
    expect(new Set(result.pages[0].resources).size).toBe(4)
    for (const resource of result.pages[0].resources) {
      expect(resource.length).toBeLessThanOrEqual(127)
    }
  })
})
