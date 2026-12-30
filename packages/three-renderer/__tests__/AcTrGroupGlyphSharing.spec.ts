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
import {
  FontManager,
  MESH_GLYPH_PLACEMENTS_USERDATA
} from '@mlightcad/mtext-renderer'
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

/**
 * Like {@link renderGlyph} for a TrueType font: no mesh, only the placement of
 * a unit glyph that may be drawn by the scene-level glyph batch.
 */
function renderTrueTypeGlyph(data: GlyphData) {
  const root = renderGlyph(data)
  const mesh = root.children[0] as THREE.Mesh
  mesh.updateMatrix()
  const run = new THREE.Object3D()
  run.userData[MESH_GLYPH_PLACEMENTS_USERDATA] = [
    { geometry: mesh.geometry, matrixElements: mesh.matrix.toArray() }
  ]
  run.userData.meshGlyphMaterial = mesh.material
  root.remove(mesh)
  root.add(run)
  return root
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

const LINETYPE_SYMBOLS = [
  ['TEXT', { elementTypeFlag: 2, text: 'GAS' }],
  ['SHAPE', { elementTypeFlag: 4, shapeNumber: 132 }]
] as const

/** Adds linetype `COMPLEX`: a dash of 4, then `symbol` in a gap of 3. */
function addComplexLinetype(
  db: AcDbDatabase,
  symbol: (typeof LINETYPE_SYMBOLS)[number][1]
) {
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

/**
 * World positions of all mesh vertices, sorted. Unlike {@link glyphPlaces} it
 * also counts glyphs that a block template merged into one mesh.
 */
function meshVertices(root: THREE.Object3D) {
  const vertices: string[] = []
  const vertex = new THREE.Vector3()
  root.updateMatrixWorld(true)
  root.traverse(child => {
    // Wide line segments are meshes too, but keep their points elsewhere.
    const position =
      child instanceof THREE.Mesh && child.geometry.getAttribute('position')
    if (!position) {
      return
    }
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld)
      // Merged block geometry is float32.
      vertices.push([vertex.x, vertex.y].map(value => value.toFixed(3)).join())
    }
  })
  return vertices.sort()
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

    it.each(LINETYPE_SYMBOLS)(
      'still shares one mesh between %s linetype symbols',
      async (_, symbol) => {
        const db = createDatabase()
        addComplexLinetype(db, symbol)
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

    it.each(LINETYPE_SYMBOLS)(
      'keeps %s linetype symbols of a nested block on their line',
      async (_, symbol) => {
        const db = createDatabase()
        addComplexLinetype(db, symbol)
        const inner = new AcDbBlockTableRecord()
        inner.name = 'INNER'
        db.tables.blockTable.add(inner)
        const line = new AcDbLine(
          new AcGePoint3d(0, 0, 0),
          new AcGePoint3d(21, 0, 0)
        )
        line.lineType = 'COMPLEX'
        inner.appendEntity(line)
        const outer = new AcDbBlockTableRecord()
        outer.name = 'OUTER'
        db.tables.blockTable.add(outer)
        const nested = new AcDbBlockReference('INNER')
        nested.position = new AcGePoint3d(30, 5, 0)
        nested.rotation = Math.PI / 6
        outer.appendEntity(nested)

        const renderer = createRenderer()
        const drawInsert = async (
          name: string,
          position: AcGePoint3d,
          rotation: number
        ) => {
          const insert = new AcDbBlockReference(name)
          insert.position = position
          insert.rotation = rotation
          db.tables.blockTable.modelSpace.appendEntity(insert)
          const group = draw(insert, renderer)
          await group[method]()
          return meshVertices(group)
        }

        const throughOuter = await drawInsert(
          'OUTER',
          new AcGePoint3d(100, 0, 0),
          0
        )
        const direct = await drawInsert(
          'INNER',
          new AcGePoint3d(130, 5, 0),
          Math.PI / 6
        )

        // Three symbols of one triangle each
        expect(throughOuter).toHaveLength(9)
        expect(throughOuter).toEqual(direct)
      }
    )

    // The frame of a clipped INSERT is such a line.
    it.each(LINETYPE_SYMBOLS)(
      'keeps %s linetype symbols of a line added to a drawn block',
      async (_, symbol) => {
        const db = createDatabase()
        addComplexLinetype(db, symbol)
        const line = new AcDbLine(
          new AcGePoint3d(0, 0, 0),
          new AcGePoint3d(21, 0, 0)
        )
        line.lineType = 'COMPLEX'
        db.tables.blockTable.modelSpace.appendEntity(line)
        const renderer = createRenderer()
        const group = renderer.group([]) as AcTrGroup
        group.addChild(draw(line, renderer))
        group.applyMatrix(
          new THREE.Matrix4().makeTranslation(100, 0, 0) as never
        )
        await group[method]()

        const places = glyphPlaces(group).map(([x]) => x)
        expect(places).toHaveLength(3)
        expect(places.map(x => Math.floor((x - 100) / 7))).toEqual([0, 1, 2])
        expect(places[1] - places[0]).toBeCloseTo(7)
      }
    )

    it.each(LINETYPE_SYMBOLS)(
      'cuts %s linetype symbols of a clipped INSERT, each at its place',
      async (_, symbol) => {
        const db = createDatabase()
        addComplexLinetype(db, symbol)
        const line = new AcDbLine(
          new AcGePoint3d(0, 0, 0),
          new AcGePoint3d(21, 0, 0)
        )
        line.lineType = 'COMPLEX'
        db.tables.blockTable.modelSpace.appendEntity(line)
        const renderer = createRenderer()
        const template = renderer.group([draw(line, renderer)]) as AcTrGroup
        await template[method]()
        const whole = findGlyphs(template).map(glyph =>
          new THREE.Box3().setFromObject(glyph)
        )
        expect(whole).toHaveLength(3)

        // Through the middle of the second of three symbols.
        const middle = whole[1].getCenter(new THREE.Vector3()).x
        const group = renderer.group([draw(line, renderer)]) as AcTrGroup
        group.userData.spatialClip = {
          points: [
            { x: -1, y: -5 },
            { x: middle, y: -5 },
            { x: middle, y: 5 },
            { x: -1, y: 5 }
          ]
        }
        group.applySpatialClip()
        await group[method]()

        const cut = findGlyphs(group).map(glyph =>
          new THREE.Box3().setFromObject(glyph)
        )
        expect(cut.map(({ min, max }) => [min.x, max.x])).toEqual([
          [whole[0].min.x, whole[0].max.x],
          [whole[1].min.x, middle]
        ])
      }
    )

    it('keeps TrueType linetype text of a block on its line', async () => {
      const db = createDatabase()
      addComplexLinetype(db, { elementTypeFlag: 2, text: 'GAS' })
      const block = new AcDbBlockTableRecord()
      block.name = 'LINE'
      db.tables.blockTable.add(block)
      const line = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(21, 0, 0)
      )
      line.lineType = 'COMPLEX'
      block.appendEntity(line)

      const renderer = createRenderer()
      const text = AcTrMTextRenderer.getInstance()
      jest
        .spyOn(text, 'syncRenderMText')
        .mockImplementation(renderTrueTypeGlyph as never)
      jest
        .spyOn(text, 'asyncRenderMText')
        .mockImplementation((async (data: GlyphData) =>
          renderTrueTypeGlyph(data)) as never)
      jest.spyOn(text, 'getMeshGlyphInstancing').mockReturnValue(true)

      // The second insert is cloned from the block cache.
      for (const x of [100, 200]) {
        const insert = new AcDbBlockReference('LINE')
        insert.position = new AcGePoint3d(x, 0, 0)
        db.tables.blockTable.modelSpace.appendEntity(insert)

        const group = draw(insert, renderer)
        await group[method]()

        // Lower left corners of the triangles, in the middle of each gap
        const corners = meshVertices(group).filter(vertex =>
          vertex.endsWith('.500,0.000')
        )
        expect(corners).toEqual(
          [5.5, 6.5, 12.5, 13.5, 19.5, 20.5].map(
            offset => `${(x + offset).toFixed(3)},0.000`
          )
        )
        expect(text.hasMeshGlyphSlots(insert.objectId)).toBe(false)

        // Zoom extents and selection use these bounds: the line and its text,
        // with the placement of each symbol applied once.
        expect(group.wcsBbox.min.toArray()).toEqual([x, 0, 0])
        expect(group.wcsBbox.max.toArray()).toEqual([x + 20.5, 1, 0])
      }
    })
  }
)
