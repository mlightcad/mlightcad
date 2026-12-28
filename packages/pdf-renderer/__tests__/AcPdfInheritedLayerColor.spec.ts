import {
  AcCmColor,
  AcDbArcAlignedText,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbHatch,
  acdbHostApplicationServices,
  AcDbLayerTableRecord,
  AcDbLine,
  AcDbText,
  AcGePoint2d,
  AcGePoint3d,
  AcGePolyline2d
} from '@mlightcad/data-model'

import { exportDatabaseToPdf } from '../src/AcPdfExport'
import { AcPdfContentWriter } from '../src/pdf/AcPdfContentWriter'
import type { AcPdfGlyphProvider } from '../src/text/AcPdfGlyphProvider'

const BROWN = 0x8b5a2b
const BLUE = 0x0000ff
const GREEN = 0x00aa00

function rgb(value: number): AcCmColor {
  return new AcCmColor().setRGBValue(value)
}

function createDb() {
  const db = new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  for (const [name, color] of [
    ['Brown', BROWN],
    ['Blue', BLUE],
    ['Green', GREEN]
  ] as const) {
    const layer = new AcDbLayerTableRecord({ name })
    layer.color = rgb(color)
    db.tables.layerTable.add(layer)
  }
  return db
}

function addBlock(db: AcDbDatabase, name: string) {
  const block = new AcDbBlockTableRecord()
  block.name = name
  db.tables.blockTable.add(block)
  return block
}

function arcText(text = 'FDC') {
  const arc = new AcDbArcAlignedText()
  arc.layer = '0'
  arc.color = new AcCmColor().setByLayer()
  arc.textString = text
  arc.textSize = 1
  arc.radius = 5
  arc.startAngle = 0
  arc.endAngle = Math.PI
  return arc
}

function insert(name: string, layer: string) {
  const ref = new AcDbBlockReference(name)
  ref.layer = layer
  ref.color = rgb(GREEN)
  return ref
}

function provider(grouped: boolean): AcPdfGlyphProvider {
  return {
    async renderMText(data, _style, colors) {
      const primitives = {
        triangles: new Float32Array([0, 0, 2, 0, 1, 1]),
        polylines: new Float32Array([2, 0, 0, 1, 1])
      }
      let color = colors?.byLayerColor ?? 0
      if (typeof colors?.entityRgb === 'number') color = colors.entityRgb
      else if (colors?.entityIsForeground) color = 0
      return {
        primitives,
        colorGroups: grouped
          ? [
              { rgb: color, primitives },
              ...(data.text?.includes('\\C') ? [{ rgb: BLUE, primitives }] : [])
            ]
          : undefined,
        box: { min: { x: 0, y: 0 }, max: { x: 2, y: 1 } },
        actualText: data.text ?? ''
      }
    },
    async renderShape() {
      return {
        primitives: {
          triangles: new Float32Array(0),
          polylines: new Float32Array(0)
        },
        box: { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } }
      }
    }
  }
}

async function paintedColors(db: AcDbDatabase, grouped = true) {
  const result: { kind: string; color: number }[] = []
  const original = AcPdfContentWriter.prototype.drawOps
  const spy = jest
    .spyOn(AcPdfContentWriter.prototype, 'drawOps')
    .mockImplementation(function (this: AcPdfContentWriter, ops, map, matrix) {
      for (const op of ops) {
        if (op.kind !== 'image') {
          const { r, g, b } = op.style.rgb
          result.push({
            kind: op.kind,
            color:
              (Math.round(r * 255) << 16) |
              (Math.round(g * 255) << 8) |
              Math.round(b * 255)
          })
        }
      }
      return original.call(this, ops, map, matrix)
    })
  try {
    await exportDatabaseToPdf(db, {
      textMode: 'vector',
      glyphProvider: provider(grouped)
    })
  } finally {
    spy.mockRestore()
  }
  return result
}

describe('PDF layer-0 ByLayer colour inheritance', () => {
  it.each([false, true])(
    'colours arc-aligned text with the INSERT layer (glyph groups: %s)',
    async grouped => {
      const db = createDb()
      addBlock(db, 'FDC').appendEntity(arcText())
      db.tables.blockTable.modelSpace.appendEntity(insert('FDC', 'Brown'))
      db.tables.blockTable.modelSpace.appendEntity(insert('FDC', 'Blue'))
      db.tables.blockTable.modelSpace.appendEntity(insert('FDC', '0'))

      const colors = await paintedColors(db, grouped)
      expect(
        colors.filter(c => c.kind === 'triangles').map(c => c.color)
      ).toEqual([BROWN, BROWN, BROWN, BLUE, BLUE, BLUE, 0, 0, 0])
      expect(
        colors.filter(c => c.kind === 'polylines').map(c => c.color)
      ).toEqual([BROWN, BROWN, BROWN, BLUE, BLUE, BLUE, 0, 0, 0])
    }
  )

  it('preserves explicit colours and colours of other layers', async () => {
    const db = createDb()
    const block = addBlock(db, 'MIXED')
    const explicit = arcText('A')
    explicit.color = new AcCmColor()
    explicit.color.colorIndex = 7
    block.appendEntity(explicit)

    const ownLayer = new AcDbText()
    ownLayer.textString = 'B'
    ownLayer.height = 1
    ownLayer.layer = 'Green'
    ownLayer.color = new AcCmColor().setByLayer()
    block.appendEntity(ownLayer)

    const line = new AcDbLine(
      new AcGePoint3d(0, 0, 0),
      new AcGePoint3d(5, 0, 0)
    )
    line.layer = '0'
    line.color = new AcCmColor().setByLayer()
    block.appendEntity(line)

    db.tables.blockTable.modelSpace.appendEntity(insert('MIXED', 'Brown'))
    const top = new AcDbLine(new AcGePoint3d(0, 1, 0), new AcGePoint3d(5, 1, 0))
    top.layer = '0'
    top.color = new AcCmColor().setByLayer()
    db.tables.blockTable.modelSpace.appendEntity(top)

    const colors = await paintedColors(db, false)
    expect(
      colors.filter(c => c.kind === 'triangles').map(c => c.color)
    ).toEqual([0, GREEN])
    expect(colors.filter(c => c.kind === 'stroke').map(c => c.color)).toEqual([
      BROWN,
      0
    ])
  })

  it.each(['OUTER', '*U1'])(
    'uses the nearest non-zero nested INSERT layer in %s',
    async outerName => {
      const db = createDb()
      addBlock(db, 'INNER').appendEntity(arcText('A'))
      const outer = addBlock(db, outerName)
      outer.appendEntity(insert('INNER', 'Blue'))
      outer.appendEntity(insert('INNER', '0'))
      db.tables.blockTable.modelSpace.appendEntity(insert(outerName, 'Brown'))

      const colors = await paintedColors(db)
      expect(
        colors.filter(c => c.kind === 'triangles').map(c => c.color)
      ).toEqual([BLUE, BROWN])
    }
  )

  it.each([0xffffff, 0xfafafa, BROWN])(
    'keeps hatch background colours consistent with the inherited layer (%i)',
    async value => {
      const db = createDb()
      const layer = new AcDbLayerTableRecord({ name: 'HatchBackground' })
      layer.color = rgb(value)
      db.tables.layerTable.add(layer)
      const makeHatch = (layerName: string) => {
        const hatch = new AcDbHatch()
        hatch.layer = layerName
        hatch.color = new AcCmColor().setByLayer()
        hatch.patternName = 'ANSI31'
        hatch.patternScale = 1
        hatch.backgroundColor = new AcCmColor().setByLayer()
        hatch.add(
          new AcGePolyline2d(
            [
              new AcGePoint2d(0, 0),
              new AcGePoint2d(10, 0),
              new AcGePoint2d(10, 10),
              new AcGePoint2d(0, 10)
            ],
            true
          )
        )
        return hatch
      }
      addBlock(db, 'HATCH').appendEntity(makeHatch('0'))
      db.tables.blockTable.modelSpace.appendEntity(
        insert('HATCH', 'HatchBackground')
      )
      const colors = await paintedColors(db)
      expect(colors.filter(c => c.kind === 'fill').map(c => c.color)).toEqual([
        value
      ])
    }
  )
})
