import {
  AcCmTransparency,
  AcDbDatabase,
  AcDbVisualStyle,
  AcGiRenderMode,
  AcGiSubEntityTraits,
  AcGiVisualStyleType
} from '@mlightcad/data-model'
import * as THREE from 'three'

import { AcTrBatchedGroup } from '../src/batch/AcTrBatchedGroup'
import { AcTrBatchedLine } from '../src/batch/AcTrBatchedLine'
import { AcTrBatchedMesh } from '../src/batch/AcTrBatchedMesh'
import { actrGetObjectDrawOrderKey } from '../src/batch/AcTrDrawOrderKey'
import {
  actrClearDrawOrderZAllocator,
  actrSetDrawOrderZAllocator
} from '../src/batch/AcTrDrawOrderZ'
import { AcTrGroup } from '../src/object/AcTrGroup'
import { AcTrLineSegments } from '../src/object/AcTrLineSegments'
import { AcTrTriangleMesh } from '../src/object/AcTrTriangleMesh'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import { AcTrSubEntityTraitsUtil } from '../src/util'
import { getSceneDrawableUserData } from '../src/util/AcTrObjectUserData'

const createContext = (type = AcGiVisualStyleType.Realistic) => {
  const db = new AcDbDatabase()
  db.createDefaultData()
  const style = new AcDbVisualStyle()
  style.description = AcGiVisualStyleType[type]
  style.type = type
  db.objects.visualStyle.setAt(style.description, style)
  const vport = db.ensureActiveVport()
  vport.visualStyleObjectId = style.objectId
  vport.renderMode = AcGiRenderMode.GOURAUD_SHADED
  const context = new AcTrRenderContext()
  context.database = db
  return context
}

const createMesh = (
  context: AcTrRenderContext,
  objectId: string,
  patch: Partial<AcGiSubEntityTraits> = {}
) => {
  const mesh = new AcTrTriangleMesh(
    new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    new Uint32Array([0, 1, 2]),
    { ...AcTrSubEntityTraitsUtil.createDefaultTraits(), ...patch },
    context
  )
  mesh.objectId = objectId
  mesh.layerName = '0'
  return mesh
}

const createEdges = (context: AcTrRenderContext) =>
  new AcTrLineSegments(
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    3,
    new Uint16Array([0, 1, 1, 2, 2, 0]),
    AcTrSubEntityTraitsUtil.createDefaultTraits(),
    context
  )

const findMeshBatch = (group: AcTrBatchedGroup) =>
  group.children.find(
    (child): child is AcTrBatchedMesh => child instanceof AcTrBatchedMesh
  )!

const findLineBatch = (group: AcTrBatchedGroup) =>
  group.children.find(
    (child): child is AcTrBatchedLine => child instanceof AcTrBatchedLine
  )!

const findUnbatchedMesh = (group: AcTrBatchedGroup) => {
  let found: THREE.Mesh | undefined
  group.traverse(child => {
    if (
      child instanceof THREE.Mesh &&
      !(child instanceof AcTrBatchedMesh) &&
      getSceneDrawableUserData(child).noBatch
    ) {
      found = child
    }
  })
  return found!
}

describe('AcTrBatchedGroup depth-preserving meshes', () => {
  let group: AcTrBatchedGroup

  beforeEach(() => {
    let nextKey = 1000
    actrSetDrawOrderZAllocator(() => nextKey++)
    group = new AcTrBatchedGroup()
  })

  afterEach(() => {
    group.clear()
    actrClearDrawOrderZAllocator()
  })

  it('keeps shaded edges at the depth of their mesh', () => {
    const context = createContext(AcGiVisualStyleType.ShadedWithEdges)
    const entity = new AcTrGroup(
      [createMesh(context, 'solid'), createEdges(context)],
      context
    )
    entity.objectId = 'solid'
    entity.layerName = '0'

    group.addEntity(entity)

    const meshKey = findMeshBatch(group).getDrawOrderKeyAt(0)
    const edgeKey = findLineBatch(group).getDrawOrderKeyAt(0)
    expect(meshKey).toBe(0)
    // Above its own faces, but by less than one entity step, so faces in
    // front still hide it.
    expect(edgeKey).toBeGreaterThan(meshKey)
    expect(edgeKey).toBeLessThan(1)
  })

  it('leaves lines of entities without a mesh in the draw-order bands', () => {
    const edges = createEdges(createContext())
    edges.objectId = 'line'
    edges.layerName = '0'

    group.addEntity(edges)

    expect(findLineBatch(group).getDrawOrderKeyAt(0)).toBe(1000)
  })

  it('does not move meshes or their edges on a draw-order sync', () => {
    const context = createContext(AcGiVisualStyleType.ShadedWithEdges)
    const entity = new AcTrGroup(
      [createMesh(context, 'solid'), createEdges(context)],
      context
    )
    entity.objectId = 'solid'
    entity.layerName = '0'
    group.addEntity(entity)
    const edgeKey = findLineBatch(group).getDrawOrderKeyAt(0)

    group.setEntityDrawOrderKey('solid', 500)

    expect(findMeshBatch(group).getDrawOrderKeyAt(0)).toBe(0)
    expect(findLineBatch(group).getDrawOrderKeyAt(0)).toBe(edgeKey)
  })

  it('draws transparent meshes at the same real depth as opaque ones', () => {
    const context = createContext()
    group.addEntity(
      createMesh(context, 'glass', { transparency: new AcCmTransparency(128) })
    )

    const mesh = findUnbatchedMesh(group)
    expect(actrGetObjectDrawOrderKey(mesh)).toBe(0)

    group.setEntityDrawOrderKey('glass', 500)
    expect(actrGetObjectDrawOrderKey(mesh)).toBe(0)
  })
})
