import {
  AcDbDatabase,
  AcDbLine,
  AcDbLinetypeTableRecord,
  acdbHostApplicationServices,
  AcGePoint3d
} from '@mlightcad/data-model'
import pako from 'pako'
import { PDFDocument, PDFRawStream } from 'pdf-lib'

import { exportDatabaseToPdf } from '../src/AcPdfExport'
import { AcPdfExportOptions } from '../src/AcPdfExportOptions'

/** A drawing with one line, two units on and one off, linetype scale 0.5. */
function createDashedDatabase() {
  const db = new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  db.createDefaultData()
  db.tables.linetypeTable.add(
    new AcDbLinetypeTableRecord({
      name: 'DASH2GAP1',
      standardFlag: 0,
      description: '',
      totalPatternLength: 3,
      pattern: [
        { elementLength: 2, elementTypeFlag: 0 },
        { elementLength: -1, elementTypeFlag: 0 }
      ]
    })
  )
  const line = new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(60, 0, 0))
  line.lineType = 'DASH2GAP1'
  line.linetypeScale = 0.5
  db.tables.blockTable.modelSpace.appendEntity(line)
  return db
}

async function exportedDashes(db: AcDbDatabase, options?: AcPdfExportOptions) {
  const doc = await PDFDocument.load(await exportDatabaseToPdf(db, options))
  const dashes: string[] = []
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue
    let content = object.contents
    try {
      content = pako.inflate(content)
    } catch {
      // Not compressed.
    }
    const text = new TextDecoder('latin1').decode(content)
    for (const match of text.matchAll(/\[([\d. ]+)\] \S+ d\b/g)) {
      dashes.push(match[1])
    }
  }
  return dashes
}

describe('PDF linetype scale', () => {
  it('uses LTSCALE and the scale of the entity, not CELTSCALE', async () => {
    const db = createDashedDatabase()
    db.ltscale = 4
    db.celtscale = 3

    expect(await exportedDashes(db)).toEqual(['4 2'])
  })

  it('still multiplies by an explicit celtscale option', async () => {
    const db = createDashedDatabase()

    expect(await exportedDashes(db, { celtscale: 3 })).toEqual(['3 1.5'])
  })
})
