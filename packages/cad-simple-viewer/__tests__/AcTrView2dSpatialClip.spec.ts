jest.mock('../src/editor/input/ui/AcEdMTextEditor', () => ({
  AcEdMTextEditor: { getActiveInputBox: jest.fn(() => null) }
}))

jest.mock('three/examples/jsm/libs/stats.module.js', () => ({
  __esModule: true,
  default: class StatsMock {}
}))

import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbEntity,
  AcDbLine,
  acdbSetBlockReferenceSpatialFilter,
  AcGePoint3d
} from '@mlightcad/data-model'
import { AcTrEntity, AcTrGroup, AcTrRenderer } from '@mlightcad/three-renderer'
import * as THREE from 'three'

import { AcTrInheritedLayerMaterialMapper, AcTrView2d } from '../src/view'

/** An INSERT of a line from 100,0 to 110,0, clipped to X from 102 to 105. */
function createClippedInsert() {
  const database = new AcDbDatabase()
  database.createDefaultData()
  const block = new AcDbBlockTableRecord()
  block.name = 'LINE'
  database.tables.blockTable.add(block)
  block.appendEntity(
    new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(10, 0, 0))
  )
  const insert = new AcDbBlockReference('LINE')
  insert.position = new AcGePoint3d(100, 0, 0)
  database.tables.blockTable.modelSpace.appendEntity(insert)
  acdbSetBlockReferenceSpatialFilter(insert, {
    vertices: [
      { x: 102, y: -1 },
      { x: 105, y: 1 }
    ]
  })
  return { database, insert }
}

function createView(database: AcDbDatabase) {
  const renderer = new AcTrRenderer({
    getSize: (target: THREE.Vector2) => target.set(800, 600),
    setSize: () => {},
    getClearColor: () => new THREE.Color(0, 0, 0),
    getClearAlpha: () => 1,
    domElement: {}
  } as unknown as THREE.WebGLRenderer)
  renderer.context.database = database
  const added: AcTrEntity[] = []
  const view = Object.assign(Object.create(AcTrView2d.prototype), {
    _renderer: renderer,
    _convertPhaseMs: { addEntity: 0 },
    _layerAppearance: { refreshTextMaterialsInObjectTree: () => {} },
    _inheritedLayerMaterialMapper: new AcTrInheritedLayerMaterialMapper(
      () => undefined as never,
      renderer
    ),
    _scene: { addEntity: (entity: AcTrEntity) => added.push(entity) },
    ensureSceneLayer: (name: string) => name,
    applySessionHiddenObjectState: () => {}
  }) as {
    drawEntity: (entity: AcDbEntity) => AcTrGroup
    prepareGroupSpatial: (group: AcTrGroup) => object
    commitGroupFragments: (
      group: AcTrGroup,
      objects: THREE.Object3D[],
      spatial: object,
      options: object
    ) => Promise<void>
  }
  return { view, added }
}

describe('a clipped INSERT in the view', () => {
  it('is cut when it is drawn', () => {
    const { database, insert } = createClippedInsert()
    const group = createView(database).view.drawEntity(insert)
    group.updateMatrixWorld(true)
    const drawn = new THREE.Box3()
    group.traverse(child => {
      if (child instanceof THREE.LineSegments) {
        drawn.expandByObject(child)
      }
    })
    const { min, max } = drawn
    expect(min.x).toBeCloseTo(102)
    expect(max.x).toBeCloseTo(105)
    expect(group.wcsBbox.min.x).toBeCloseTo(102)
    expect(group.wcsBbox.max.x).toBeCloseTo(105)
  })

  it('is marked in the scene, for the extents of the drawing', async () => {
    const { database, insert } = createClippedInsert()
    const { view, added } = createView(database)
    const group = view.drawEntity(insert)
    const spatial = view.prepareGroupSpatial(group)
    const children = group.children
    group.children = []
    await view.commitGroupFragments(group, children, spatial, {
      progressive: false,
      epoch: 0,
      layerZeroOnly: group.isOnTheSameLayer
    })
    expect(added.length).toBeGreaterThan(0)
    for (const entity of added) {
      expect(entity.userData.spatialClip).toBe(group.userData.spatialClip)
      expect(entity.wcsBbox.max.x).toBeCloseTo(105)
    }
  })
})
