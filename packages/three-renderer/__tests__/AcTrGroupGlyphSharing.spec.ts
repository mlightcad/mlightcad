import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbEntity,
  acdbHostApplicationServices,
  AcDbLine,
  AcDbLinetypeTableRecord,
  AcDbMText,
  AcDbTable,
  AcGePoint3d,
  AcGiMTextAttachmentPoint
} from '@mlightcad/data-model'
import { FontManager } from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

import { AcTrGroup } from '../src/object/AcTrGroup'
import { AcTrMTextRenderer } from '../src/renderer/AcTrMTextRenderer'
import { AcTrRenderer } from '../src/renderer/AcTrRenderer'

const GLYPH = 'glyph'

type GlyphData = { position: THREE.Vector3Like }

/** Stands in for mtext-renderer: one mesh at the position given in the data. */
function renderGlyph(data: GlyphData) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0], 3)
  )
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
  mesh.name = GLYPH
  mesh.position.copy(data.position)
  const root = new THREE.Group()
  root.add(mesh)
  return Object.assign(root, {
    box: new THREE.Box3(),
    createLayoutData: () => ({ lines: [], chars: [] })
  })
}

function createRenderer() {
  const renderer = new AcTrRenderer({
    getSize: (target: THREE.Vector2) => target.set(800, 600)
  } as unknown as THREE.WebGLRenderer)
  const text = AcTrMTextRenderer.getInstance()
  jest.spyOn(text, 'syncRenderMText').mockImplementation(renderGlyph as never)
  jest.spyOn(text, 'syncRenderShape').mockImplementation(renderGlyph as never)
  jest
    .spyOn(text, 'asyncRenderMText')
    .mockImplementation((async (data: GlyphData) => renderGlyph(data)) as never)
  jest
    .spyOn(text, 'asyncRenderShape')
    .mockImplementation((async (data: GlyphData) => renderGlyph(data)) as never)
  return renderer
}

function createDatabase() {
  const db = new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  return db
}

function createMaskedMText(text: string, x: number, y: number) {
  const mtext = new AcDbMText()
  mtext.contents = text
  mtext.height = 2
  mtext.location = new AcGePoint3d(x, y, 0)
  mtext.backgroundFill = true
  return mtext
}

function draw(entity: AcDbEntity, renderer: AcTrRenderer) {
  return entity.worldDraw(renderer) as unknown as AcTrGroup
}

function findGlyphs(root: THREE.Object3D) {
  const glyphs: THREE.Mesh[] = []
  root.updateMatrixWorld(true)
  root.traverse(child => {
    if (child.name === GLYPH) {
      glyphs.push(child as THREE.Mesh)
    }
  })
  return glyphs
}

function glyphPlaces(root: THREE.Object3D) {
  return findGlyphs(root).map(glyph => {
    const { x, y } = new THREE.Vector3().setFromMatrixPosition(
      glyph.matrixWorld
    )
    return [x, y]
  })
}

describe.each(['syncDraw', 'asyncDraw'] as const)(
  'AcTrGroup glyph sharing in %s',
  method => {
    const { awaitFontsBeforeDraw } = FontManager.instance

    beforeEach(() => {
      // As in the viewer: with asyncDraw, blocks are cloned before their text
      // is drawn, so the clones have to tell linetype symbols from other text.
      FontManager.instance.awaitFontsBeforeDraw = method === 'asyncDraw'
    })

    afterEach(() => {
      FontManager.instance.awaitFontsBeforeDraw = awaitFontsBeforeDraw
      jest.restoreAllMocks()
    })

    it('keeps equal masked MTEXT of a block at their own places', async () => {
      const db = createDatabase()
      const block = new AcDbBlockTableRecord()
      block.name = 'MASKED'
      db.tables.blockTable.add(block)
      block.appendEntity(createMaskedMText('6', 1, 2))
      block.appendEntity(createMaskedMText('6', 11, 2))

      const renderer = createRenderer()
      // The second insert is cloned from the block cache.
      for (const x of [100, 200]) {
        const insert = new AcDbBlockReference('MASKED')
        insert.position = new AcGePoint3d(x, 0, 0)
        db.tables.blockTable.modelSpace.appendEntity(insert)

        const group = draw(insert, renderer)
        await group[method]()

        expect(glyphPlaces(group)).toEqual([
          [x + 1, 2],
          [x + 11, 2]
        ])
      }
    })

    it('keeps masked MTEXT of a nested block in place', async () => {
      const db = createDatabase()
      const inner = new AcDbBlockTableRecord()
      inner.name = 'INNER'
      db.tables.blockTable.add(inner)
      inner.appendEntity(createMaskedMText('6', 1, 2))
      const outer = new AcDbBlockTableRecord()
      outer.name = 'OUTER'
      db.tables.blockTable.add(outer)
      const nested = new AcDbBlockReference('INNER')
      nested.position = new AcGePoint3d(30, 0, 0)
      outer.appendEntity(nested)
      const insert = new AcDbBlockReference('OUTER')
      insert.position = new AcGePoint3d(100, 0, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      const group = draw(insert, createRenderer())
      await group[method]()

      expect(glyphPlaces(group)).toEqual([[131, 2]])
    })

    it('keeps equal texts of a table without a block in their cells', async () => {
      const db = createDatabase()
      const table = new AcDbTable('T', 2, 2)
      db.tables.blockTable.modelSpace.appendEntity(table)
      table.setUniformRowHeight(10)
      table.setUniformColumnWidth(20)
      for (let i = 0; i < 4; i++) {
        table.setCell(i, {
          text: 'A',
          attachmentPoint: AcGiMTextAttachmentPoint.MiddleCenter
        } as never)
      }

      const group = draw(table, createRenderer())
      await group[method]()

      const places = glyphPlaces(group)
      expect(places).toHaveLength(4)
      expect(new Set(places.map(String)).size).toBe(4)
    })

    it.each([
      ['TEXT', { elementTypeFlag: 2, text: 'GAS' }],
      ['SHAPE', { elementTypeFlag: 4, shapeNumber: 132 }]
    ])(
      'still shares one mesh between %s linetype symbols',
      async (_, symbol) => {
        const db = createDatabase()
        db.tables.linetypeTable.add(
          new AcDbLinetypeTableRecord({
            name: 'COMPLEX',
            standardFlag: 0,
            description: '',
            totalPatternLength: 7,
            pattern: [
              { elementLength: 4, elementTypeFlag: 0 },
              { elementLength: -3, scale: 1, ...symbol }
            ]
          })
        )
        const renderer = createRenderer()
        const lines = [0, 10].map(y => {
          const line = new AcDbLine(
            new AcGePoint3d(0, y, 0),
            new AcGePoint3d(21, y, 0)
          )
          line.lineType = 'COMPLEX'
          db.tables.blockTable.modelSpace.appendEntity(line)
          return draw(line, renderer)
        })
        // Inside a block the symbols are drawn by the group, not by the line.
        const template = renderer.group(lines)
        const clone = template.fastDeepClone(true)

        for (const group of [template, clone]) {
          await group[method]()

          const glyphs = findGlyphs(group)
          expect(glyphs).toHaveLength(6)
          expect(new Set(glyphs.map(glyph => glyph.geometry)).size).toBe(1)
          expect(new Set(glyphPlaces(group).map(String)).size).toBe(6)
        }
      }
    )
  }
)
