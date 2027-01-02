import {
  AcDbAttribute,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbDictionary,
  acdbHostApplicationServices,
  AcDbMText,
  type AcDbObject,
  AcDbText,
  AcGePoint3d
} from '@mlightcad/data-model'
import { exportDatabaseToPdf } from '@mlightcad/pdf-renderer'
import { AcTrMTextRenderer } from '@mlightcad/three-renderer'

import { AcPdfContentWriter } from '../../pdf-renderer/src/pdf/AcPdfContentWriter'
import { acexPdfCreateGlyphProvider } from '../src/AcExPdfGlyphProvider'

function mesh(points: number[][], rgb: number, userData = {}) {
  return {
    isMesh: true,
    userData,
    material: { color: { getHex: () => rgb } },
    geometry: {
      getAttribute: () => ({
        count: points.length,
        getX: (i: number) => points[i]![0]!,
        getY: (i: number) => points[i]![1]!,
        getZ: () => 0
      }),
      getIndex: () => null
    }
  }
}

/** Draws one triangle per text and, like the real one, `background` below it. */
const asyncRenderMText = jest.fn(
  async (data: { background?: { color: number } }) => {
    const nodes = [
      ...(data.background
        ? [
            mesh(
              [
                [-9, -9],
                [9, -9],
                [9, 9]
              ],
              data.background.color,
              { mtextBackground: true }
            )
          ]
        : []),
      mesh(
        [
          [0, 0],
          [2, 0],
          [1, 1]
        ],
        0x000000
      )
    ]
    return {
      traverse: (callback: (node: unknown) => void) => nodes.forEach(callback)
    }
  }
)

/** Attaches a field the way DWG and DXF store it. */
function addField(db: AcDbDatabase, object: AcDbObject) {
  const id = object.createExtensionDictionary()!
  const dictionary = db.getObjectById(id) as AcDbDictionary
  dictionary.setAt('ACAD_FIELD', new AcDbDictionary(db))
  expect(object.hasFields).toBe(true)
}

function createDatabase() {
  const db = new AcDbDatabase()
  db.createDefaultData()
  acdbHostApplicationServices().workingDatabase = db
  return db
}

/** Exports the drawing and returns the kind and color of everything painted. */
async function exportedOps(db: AcDbDatabase): Promise<string[]> {
  const painted: string[] = []
  const original = AcPdfContentWriter.prototype.drawOps
  jest
    .spyOn(AcPdfContentWriter.prototype, 'drawOps')
    .mockImplementation(function (this: AcPdfContentWriter, ops, map, matrix) {
      for (const op of ops) {
        const { r, g, b } = (
          op as { style: { rgb: { r: number; g: number; b: number } } }
        ).style.rgb
        const hex = [r, g, b].map(value =>
          Math.round(value * 255)
            .toString(16)
            .padStart(2, '0')
        )
        painted.push(`${op.kind} ${hex.join('')}`)
      }
      return original.call(this, ops, map, matrix)
    })
  await exportDatabaseToPdf(db, {
    textMode: 'vector',
    glyphProvider: acexPdfCreateGlyphProvider()
  })
  return painted
}

function createText(value: string, y: number) {
  const text = new AcDbText()
  text.textString = value
  text.height = 2
  text.position = new AcGePoint3d(0, y, 0)
  return text
}

beforeEach(() => {
  asyncRenderMText.mockClear()
  jest
    .spyOn(AcTrMTextRenderer, 'getInstance')
    .mockReturnValue({ asyncRenderMText } as unknown as AcTrMTextRenderer)
})
afterEach(() => jest.restoreAllMocks())

describe('PDF export of field values', () => {
  it('leaves out the gray field background of TEXT', async () => {
    const db = createDatabase()
    const text = createText('FIELD', 0)
    db.tables.blockTable.modelSpace.appendEntity(text)
    addField(db, text)

    expect(await exportedOps(db)).toEqual(['triangles 000000'])
    expect(asyncRenderMText).toHaveBeenCalledTimes(1)
    expect(asyncRenderMText.mock.calls[0]![0]).not.toHaveProperty('background')
  })

  it('leaves out the gray field background of an attribute', async () => {
    const db = createDatabase()
    const block = new AcDbBlockTableRecord()
    block.name = 'TITLE'
    db.tables.blockTable.add(block)
    const inner = createText('INNER', 0)
    block.appendEntity(inner)
    addField(db, inner)

    const insert = new AcDbBlockReference('TITLE')
    db.tables.blockTable.modelSpace.appendEntity(insert)
    const attribute = new AcDbAttribute()
    attribute.tag = 'FILENAME'
    attribute.textString = 'plan.dwg'
    attribute.height = 2
    attribute.position = new AcGePoint3d(0, 10, 0)
    insert.appendAttributes(attribute)
    addField(db, attribute)

    expect(await exportedOps(db)).toEqual([
      'triangles 000000',
      'triangles 000000'
    ])
  })

  it('keeps the background mask of MTEXT next to a field', async () => {
    const db = createDatabase()
    const mtext = new AcDbMText()
    mtext.contents = 'MASK'
    mtext.height = 2
    mtext.width = 20
    mtext.location = new AcGePoint3d(0, 10, 0)
    mtext.backgroundFill = true
    mtext.backgroundFillColor = 0xc0c0c0
    const text = createText('FIELD', 0)
    db.tables.blockTable.modelSpace.appendEntity([mtext, text])
    addField(db, mtext)
    addField(db, text)

    expect(await exportedOps(db)).toEqual([
      'fill c0c0c0',
      'triangles 000000',
      'triangles 000000'
    ])
  })
})
