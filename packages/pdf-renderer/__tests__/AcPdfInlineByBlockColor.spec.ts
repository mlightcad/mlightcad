import {
  AcCmColor,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbMText,
  acdbHostApplicationServices,
  AcGePoint3d
} from '@mlightcad/data-model'

import { exportDatabaseToPdf } from '../src/AcPdfExport'
import type { AcPdfGlyphProvider } from '../src/text/AcPdfGlyphProvider'

const aci = (index: number) => {
  const color = new AcCmColor()
  color.colorIndex = index
  return color
}

/** Exports `db` and returns what `\C0` or `\C256` stood for in the texts. */
async function exportInlineColors(
  db: AcDbDatabase,
  name: 'byBlockColor' | 'byLayerColor' = 'byBlockColor'
) {
  const colors = new Set<number | undefined>()
  const glyphProvider: AcPdfGlyphProvider = {
    renderMText(_data, _style, settings) {
      colors.add(settings?.[name])
      return {
        primitives: {
          triangles: new Float32Array([0, 0, 2, 0, 1, 1]),
          polylines: new Float32Array(0)
        },
        box: { min: { x: 0, y: 0 }, max: { x: 2, y: 1 } },
        actualText: ''
      }
    },
    renderShape() {
      throw new Error('no shapes here')
    }
  }
  await exportDatabaseToPdf(db, { textMode: 'vector', glyphProvider })
  return [...colors]
}

describe('inline \\C0 in the PDF', () => {
  let db: AcDbDatabase

  const createNote = (color: AcCmColor) => {
    const note = new AcDbMText()
    note.contents = 'A\\C0;B'
    note.height = 2.5
    note.location = new AcGePoint3d()
    note.color = color
    return note
  }
  const insertNote = (color: AcCmColor) => {
    const insert = new AcDbBlockReference('NOTE')
    insert.color = color
    db.tables.blockTable.modelSpace.appendEntity(insert)
  }

  beforeEach(() => {
    db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
    db.createDefaultData()
    const block = new AcDbBlockTableRecord()
    block.name = 'NOTE'
    db.tables.blockTable.add(block)
    block.appendEntity(createNote(aci(5)))
  })

  it('is the color of each insert of a block', async () => {
    insertNote(aci(1))
    insertNote(aci(3))
    insertNote(aci(1))
    expect(await exportInlineColors(db)).toEqual([0xff0000, 0x00ff00])
  })

  it('leaves \\C256 with the color of the layer', async () => {
    const layer = db.tables.layerTable.getAt('0')!
    layer.color = aci(3)
    insertNote(aci(1))
    expect(await exportInlineColors(db, 'byLayerColor')).toEqual([0x00ff00])
  })

  it('is black on paper for an insert of color 7', async () => {
    insertNote(new AcCmColor().setForeground())
    expect(await exportInlineColors(db)).toEqual([0x000000])
  })

  it('does not change outside blocks', async () => {
    db.tables.blockTable.modelSpace.appendEntity(createNote(aci(5)))
    // White is drawn black on paper, like ACI 7.
    expect(await exportInlineColors(db)).toEqual([0xffffff])
  })
})
