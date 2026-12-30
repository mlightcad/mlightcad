jest.mock('../src/editor/input/ui/AcEdMTextEditor', () => ({
  AcEdMTextEditor: { getActiveInputBox: jest.fn(() => null) }
}))

jest.mock('three/examples/jsm/libs/stats.module.js', () => ({
  __esModule: true,
  default: class StatsMock {}
}))

import {
  AcCmColor,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbEntity,
  AcDbLayerTableRecord,
  AcDbLine,
  AcDbLinetypeTableRecord,
  AcDbRenderingCache,
  acdbSetBlockReferenceSpatialFilter,
  AcGePoint3d,
  AcGiLineWeight
} from '@mlightcad/data-model'
import {
  AcTrEntity,
  AcTrGroup,
  AcTrRenderer,
  getMaterialMetadata
} from '@mlightcad/three-renderer'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'

import { AcApLayerService } from '../src/service/AcApLayerService'
import { AcTrInheritedLayerMaterialMapper, AcTrView2d } from '../src/view'
import { AcTrLayout } from '../src/view/AcTrLayout'

const WHITE = 'ffffff'
const RED = 'ff0000'
const GREEN = '00ff00'
const BLUE = '0000ff'

const LAYER_COLORS = { GREEN: 3, BLUE: 5 }

function aci(index: number) {
  const color = new AcCmColor()
  color.colorIndex = index
  return color
}

/** Draws INSERTs the way AcTrView2d commits them to the scene. */
class Drawing {
  readonly database = new AcDbDatabase()
  readonly renderer = new AcTrRenderer({
    getSize: (target: THREE.Vector2) => target.set(800, 600),
    setSize: () => {},
    getClearColor: () => new THREE.Color(0, 0, 0),
    getClearAlpha: () => 1,
    domElement: {}
  } as unknown as THREE.WebGLRenderer)
  private readonly view = Object.create(AcTrView2d.prototype) as {
    commitGroupFragments: (
      group: AcTrGroup,
      objects: THREE.Object3D[],
      spatial: object,
      options: object
    ) => Promise<void>
    addOverlayEntities: (database: AcDbDatabase) => Promise<unknown>
  }
  /** Scene layer and geometry of every line of the INSERT being committed. */
  private lines: Array<[string, THREE.BufferGeometry]> = []
  /** Every drawable of the INSERT drawn last. */
  drawables: Array<THREE.LineSegments | LineSegments2> = []

  constructor() {
    this.database.createDefaultData()
    this.renderer.context.database = this.database
    for (const [name, color] of Object.entries(LAYER_COLORS)) {
      const layer = new AcDbLayerTableRecord({ name })
      layer.color = aci(color)
      this.database.tables.layerTable.add(layer)
    }
    Object.assign(this.view, {
      _renderer: this.renderer,
      _convertPhaseMs: { addEntity: 0 },
      _layerAppearance: { refreshTextMaterialsInObjectTree: () => {} },
      _inheritedLayerMaterialMapper: new AcTrInheritedLayerMaterialMapper(
        name => AcApLayerService.resolveLayerTraits(this.database, name),
        this.renderer
      ),
      _scene: {
        addEntity: (entity: AcTrEntity) => this.collectLines(entity),
        internalScene: new THREE.Scene()
      },
      drawEntity: (entity: AcDbEntity) => entity.worldDraw(this.renderer),
      finishEntityGeometry: async () => {},
      ensureSceneLayer: (name: string) => name,
      applySessionHiddenObjectState: () => {}
    })
  }

  layer(name: string) {
    return this.database.tables.layerTable.getAt(name)!
  }

  block(name: string, ...entities: AcDbEntity[]) {
    const block = new AcDbBlockTableRecord()
    block.name = name
    this.database.tables.blockTable.add(block)
    block.appendEntity(entities)
  }

  /** Draws the database over another drawing, returns the line colors. */
  async overlay() {
    this.lines = []
    const collect = (entity: AcTrEntity) => this.collectLines(entity)
    const addEntity = jest
      .spyOn(AcTrLayout.prototype, 'addEntity')
      .mockImplementation(function (this: AcTrLayout, entity) {
        collect(entity)
        return this
      })
    await this.view.addOverlayEntities(this.database)
    addEntity.mockRestore()
    return this.lines.flatMap(([, geometry]) => [
      ...new Set(vertexColors(geometry))
    ])
  }

  private collectLines(entity: AcTrEntity) {
    entity.traverse(child => {
      if (
        child instanceof THREE.LineSegments ||
        child instanceof LineSegments2
      ) {
        // The scene batches and disposes the original.
        this.drawables.push(child.clone())
      }
      if (child instanceof THREE.LineSegments && !isFrame(child.geometry)) {
        this.lines.push([entity.layerName, child.geometry])
      }
    })
  }

  insert(blockName: string, layer: string) {
    const insert = insertOf(blockName, layer)
    this.database.tables.blockTable.modelSpace.appendEntity(insert)
    return insert
  }

  /** Returns a function that lists the distinct "layer color" of the lines. */
  async draw(blockName: string, layer: string) {
    const insert = this.insert(blockName, layer)
    const group = insert.worldDraw(this.renderer) as unknown as AcTrGroup
    group.layerName = layer
    this.lines = []
    this.drawables = []
    const children = group.children
    group.children = []
    await this.view.commitGroupFragments(
      group,
      children,
      { aggregateSpatialBbox: new THREE.Box3() },
      { progressive: false, epoch: 0, layerZeroOnly: group.isOnTheSameLayer }
    )
    const lines = this.lines
    return () =>
      [
        ...new Set(
          lines.flatMap(([name, geometry]) =>
            vertexColors(geometry).map(color => `${name} ${color}`)
          )
        )
      ].sort()
  }
}

/** The blocks hold horizontal lines only, the frame of a clip is a rectangle. */
function isFrame(geometry: THREE.BufferGeometry) {
  const { min, max } = new THREE.Box3().setFromBufferAttribute(
    geometry.getAttribute('position') as THREE.BufferAttribute
  )
  return max.y > min.y
}

function vertexColors(geometry: THREE.BufferGeometry) {
  const color = geometry.getAttribute('color')
  return Array.from({ length: color.count }, (_, i) =>
    new THREE.Color()
      .fromBufferAttribute(color, i)
      .getHexString(THREE.LinearSRGBColorSpace)
  )
}

function lineOn(layer: string, color?: AcCmColor) {
  const line = new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(10, 0, 0))
  line.layer = layer
  if (color) {
    line.color = color
  }
  return line
}

function dashedLinetype() {
  return new AcDbLinetypeTableRecord({
    name: 'DASHED',
    standardFlag: 0,
    description: 'Dashed',
    totalPatternLength: 3,
    pattern: [
      { elementLength: 2, elementTypeFlag: 0 },
      { elementLength: -1, elementTypeFlag: 0 }
    ]
  })
}

/** Number of hits of a pick in the middle of the line. */
function pick(line: THREE.LineSegments) {
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(4.5, 0, 10),
    new THREE.Vector3(0, 0, -1)
  )
  line.updateWorldMatrix(true, false)
  return raycaster.intersectObject(line, false).length
}

function insertOf(blockName: string, layer: string) {
  const insert = new AcDbBlockReference(blockName)
  insert.layer = layer
  return insert
}

describe('ByLayer color of layer-0 lines in block references', () => {
  let drawing: Drawing

  beforeEach(() => {
    AcDbRenderingCache.instance.clear()
    drawing = new Drawing()
    drawing.block('LINE', lineOn('0'))
    drawing.block('ON_ZERO', insertOf('LINE', '0'))
    drawing.block('ON_BLUE', insertOf('LINE', 'BLUE'))
  })

  it.each([
    ['LINE', 'GREEN', `GREEN ${GREEN}`],
    ['ON_ZERO', 'GREEN', `GREEN ${GREEN}`],
    ['ON_BLUE', 'GREEN', `BLUE ${BLUE}`],
    ['ON_BLUE', 'BLUE', `BLUE ${BLUE}`],
    ['ON_BLUE', '0', `BLUE ${BLUE}`],
    ['LINE', '0', `0 ${WHITE}`]
  ])('draws %s on %s as %s', async (block, layer, expected) => {
    expect((await drawing.draw(block, layer))()).toEqual([expected])
  })

  it('takes the innermost layer that is not 0', async () => {
    drawing.block('ZERO_ON_BLUE', insertOf('ON_ZERO', 'BLUE'))
    drawing.block('OUTER', insertOf('ZERO_ON_BLUE', '0'))
    expect((await drawing.draw('OUTER', 'GREEN'))()).toEqual([`BLUE ${BLUE}`])
  })

  it('keeps explicit colors and lines on other layers', async () => {
    drawing.block(
      'INNER',
      lineOn('0'),
      lineOn('0', aci(1)),
      lineOn('0', new AcCmColor().setForeground())
    )
    drawing.block(
      'OUTER',
      insertOf('INNER', 'BLUE'),
      lineOn('0'),
      lineOn('BLUE'),
      lineOn('BLUE', aci(1))
    )
    expect((await drawing.draw('OUTER', 'GREEN'))()).toEqual([
      `BLUE ${BLUE}`,
      `BLUE ${RED}`,
      `BLUE ${WHITE}`,
      `GREEN ${GREEN}`
    ])
  })

  // Clipped INSERTs are flattened into the outer block like all others.
  it.each([
    ['LINE', 'BLUE', 'GREEN', `BLUE ${BLUE}`],
    ['LINE', '0', 'GREEN', `GREEN ${GREEN}`],
    ['ON_BLUE', '0', 'GREEN', `BLUE ${BLUE}`],
    ['ON_BLUE', '0', '0', `BLUE ${BLUE}`]
  ])(
    'colors %s clipped on %s inside an INSERT on %s',
    async (block, innerLayer, layer, expected) => {
      const clipped = insertOf(block, innerLayer)
      drawing.block('CLIPPED', clipped)
      acdbSetBlockReferenceSpatialFilter(clipped, {
        vertices: [
          { x: -1, y: -1 },
          { x: 5, y: 1 }
        ]
      })
      expect((await drawing.draw('CLIPPED', layer))()).toEqual([expected])
    }
  )

  it('colors nested INSERTs of an overlay drawing', async () => {
    drawing.insert('LINE', 'GREEN')
    drawing.insert('LINE', '0')
    drawing.insert('ON_BLUE', 'GREEN')
    drawing.insert('ON_BLUE', '0')
    expect(await drawing.overlay()).toEqual([GREEN, WHITE, BLUE, BLUE])
  })

  it('does not leak the color of one INSERT into another', async () => {
    const inserts = [
      await drawing.draw('LINE', 'GREEN'),
      await drawing.draw('ON_BLUE', 'GREEN'),
      await drawing.draw('LINE', '0'),
      await drawing.draw('LINE', 'BLUE')
    ]
    // Read after the last INSERT: unbatched drawables keep these geometries.
    expect(inserts.map(colors => colors())).toEqual([
      [`GREEN ${GREEN}`],
      [`BLUE ${BLUE}`],
      [`0 ${WHITE}`],
      [`BLUE ${BLUE}`]
    ])
  })

  it('binds the material to the layer that gives the color', async () => {
    await drawing.draw('ON_BLUE', 'GREEN')
    const [line] = drawing.drawables
    const metadata = getMaterialMetadata(line.material as THREE.Material)
    expect(metadata.layer).toBe('BLUE')
  })

  it('follows a new layer color when the block is drawn again', async () => {
    await drawing.draw('ON_BLUE', 'GREEN')
    drawing.layer('BLUE').color = aci(1)
    expect((await drawing.draw('ON_BLUE', 'GREEN'))()).toEqual([`BLUE ${RED}`])
  })
})

describe('layer-0 lines in block references with line weights shown', () => {
  const DEFAULT = AcGiLineWeight.ByLineWeightDefault
  const { LineWeight000, LineWeight025, LineWeight050 } = AcGiLineWeight

  // The line keeps the geometry made for the weight of layer 0.
  it.each([
    [DEFAULT, DEFAULT, 'Continuous', 'LineBasicMaterial'],
    [DEFAULT, LineWeight000, 'Continuous', 'LineBasicMaterial'],
    [DEFAULT, LineWeight025, 'Continuous', 'LineBasicMaterial'],
    [DEFAULT, DEFAULT, 'DASHED', 'ShaderMaterial'],
    [LineWeight050, DEFAULT, 'Continuous', 'LineMaterial'],
    [LineWeight050, LineWeight000, 'Continuous', 'LineMaterial'],
    [LineWeight050, LineWeight025, 'Continuous', 'LineMaterial'],
    [LineWeight050, DEFAULT, 'DASHED', 'LineMaterial'],
    [LineWeight050, LineWeight050, 'DASHED', 'LineMaterial']
  ])(
    'draws them with layer 0 at %s and the INSERT layer at %s %s',
    async (zeroWeight, weight, linetype, expected) => {
      AcDbRenderingCache.instance.clear()
      const drawing = new Drawing()
      drawing.renderer.showLineWeight = true
      drawing.database.tables.linetypeTable.add(dashedLinetype())
      drawing.layer('0').lineWeight = zeroWeight
      drawing.layer('BLUE').lineWeight = weight
      drawing.layer('BLUE').linetype = linetype
      drawing.block('LINE', lineOn('0'))
      drawing.block('ON_BLUE', insertOf('LINE', 'BLUE'))

      for (const [block, layer] of [
        ['ON_BLUE', 'GREEN'],
        ['LINE', 'BLUE']
      ]) {
        await drawing.draw(block, layer)
        const [line] = drawing.drawables
        const material = line.material as LineMaterial
        expect(material.type).toBe(expected)
        expect(line instanceof LineSegments2).toBe(expected === 'LineMaterial')
        if (line instanceof LineSegments2) {
          const dashed = linetype === 'DASHED'
          expect(material.dashed).toBe(dashed)
          expect(line.geometry.hasAttribute('instanceDistanceStart')).toBe(
            dashed
          )
          expect(material.color.getHex()).toBe(0xff)
        } else {
          expect(pick(line)).toBe(1)
        }
      }
    }
  )
})
