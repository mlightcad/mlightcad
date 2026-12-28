import {
  AcCmColor,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLayerTableRecord,
  AcDbMText,
  AcGePoint3d
} from '@mlightcad/data-model'
import { MTextColor } from '@mlightcad/mtext-parser'
import { exportDatabaseToPdf } from '@mlightcad/pdf-renderer'
import { AcTrMTextRenderer } from '@mlightcad/three-renderer'

import { AcPdfContentWriter } from '../../pdf-renderer/src/pdf/AcPdfContentWriter'
import { acexPdfCreateGlyphProvider } from '../src/AcExPdfGlyphProvider'

jest.mock('@mlightcad/three-renderer', () => ({
  ACTR_FIELD_BACKGROUND_COLOR: 0xc0c0c0,
  actrIsMTextBackgroundFill: () => false,
  AcTrMTextRenderer: { getInstance: jest.fn() }
}))

function glyph(color: MTextColor, rgb: number) {
  const values = [0, 0, 0, 2, 0, 0, 1, 1, 0]
  return {
    isMesh: true,
    userData: { mtextColor: color },
    material: { color: { getHex: () => rgb } },
    geometry: {
      getAttribute: () => ({
        count: 3,
        getX: (i: number) => values[i * 3]!,
        getY: (i: number) => values[i * 3 + 1]!,
        getZ: (i: number) => values[i * 3 + 2]!
      }),
      getIndex: () => null
    }
  }
}

afterEach(() => jest.restoreAllMocks())

describe('PDF vector text layer colour provenance', () => {
  it.each([true, false])(
    'distinguishes ByLayer glyphs from matching inline colours (entity ByLayer: %s)',
    async entityByLayer => {
      const db = new AcDbDatabase()
      acdbHostApplicationServices().workingDatabase = db
      const layer = new AcDbLayerTableRecord({ name: 'Brown' })
      layer.color = new AcCmColor().setRGBValue(0x8b5a2b)
      db.tables.layerTable.add(layer)

      const text = new AcDbMText()
      text.layer = '0'
      text.location = new AcGePoint3d(0, 0, 0)
      text.contents = entityByLayer ? 'A{\\C7;B}' : 'A{\\C256;B}'
      text.color = entityByLayer
        ? new AcCmColor().setByLayer()
        : new AcCmColor()
      if (!entityByLayer) text.color.colorIndex = 7

      const block = new AcDbBlockTableRecord()
      block.name = 'TEXT'
      db.tables.blockTable.add(block)
      block.appendEntity(text)
      const ref = new AcDbBlockReference('TEXT')
      ref.layer = 'Brown'
      db.tables.blockTable.modelSpace.appendEntity(ref)

      jest.mocked(AcTrMTextRenderer.getInstance).mockReturnValue({
        asyncRenderMText: async (
          _data: unknown,
          _style: unknown,
          settings: { color: MTextColor }
        ) => {
          const nodes = [
            glyph(settings.color.copy(), 0x000000),
            glyph(new MTextColor(entityByLayer ? 7 : 256), 0x000000)
          ]
          return {
            traverse(callback: (node: unknown) => void) {
              nodes.forEach(callback)
            }
          }
        }
      } as unknown as AcTrMTextRenderer)

      const colors: number[] = []
      const original = AcPdfContentWriter.prototype.drawOps
      jest
        .spyOn(AcPdfContentWriter.prototype, 'drawOps')
        .mockImplementation(function (
          this: AcPdfContentWriter,
          ops,
          map,
          matrix
        ) {
          for (const op of ops) {
            if (op.kind === 'triangles') {
              const { r, g, b } = op.style.rgb
              colors.push(
                (Math.round(r * 255) << 16) |
                  (Math.round(g * 255) << 8) |
                  Math.round(b * 255)
              )
            }
          }
          return original.call(this, ops, map, matrix)
        })

      await exportDatabaseToPdf(db, {
        textMode: 'vector',
        glyphProvider: acexPdfCreateGlyphProvider()
      })
      expect(colors).toEqual(entityByLayer ? [0x8b5a2b, 0] : [0, 0x8b5a2b])
    }
  )
})
