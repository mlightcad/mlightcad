import {
  MESH_GLYPH_PLACEMENTS_USERDATA,
  type MTextObject
} from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

const mockKey = MESH_GLYPH_PLACEMENTS_USERDATA
/** World places of the glyphs handed to the scene-level glyph batch. */
const mockBatched = new Map<string, number[]>()

jest.mock('../src/renderer/AcTrMTextRenderer', () => ({
  AcTrMTextRenderer: {
    getInstance: jest.fn(() => ({
      getMeshGlyphInstancing: () => true,
      removeMeshGlyphSourceInstances: (_id: string, sourceId: string) =>
        mockBatched.delete(sourceId),
      enqueueMeshGlyphPlacementsFromObject: (
        object: THREE.Object3D,
        meta: { sourceId: string }
      ) => {
        object.updateMatrixWorld(true)
        const places: number[] = []
        object.traverse(node => {
          const placements = node.userData[mockKey] as
            | { matrixElements: number[] }[]
            | undefined
          placements?.forEach(({ matrixElements }) => {
            const world = new THREE.Matrix4()
              .fromArray(matrixElements)
              .premultiply(node.matrixWorld)
            places.push(Math.round(world.elements[12]))
          })
          delete node.userData[mockKey]
        })
        mockBatched.set(meta.sourceId, places)
        return places.length
      }
    }))
  }
}))

import { AcTrBatchedGroup } from '../src/batch/AcTrBatchedGroup'
import { AcTrEntity } from '../src/object/AcTrEntity'
import { AcTrGlyphEntity } from '../src/object/AcTrGlyphEntity'
import { AcTrGroup } from '../src/object/AcTrGroup'
import type { AcTrMTextRenderer } from '../src/renderer/AcTrMTextRenderer'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import type { AcTrSpatialClipUserData } from '../src/util/AcTrSpatialClipRegion'

const context = new AcTrRenderContext()

type Ring = [number, number][]

const RECTANGLE: Ring = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10]
]
const L_SHAPE: Ring = [
  [0, 0],
  [10, 0],
  [10, 4],
  [4, 4],
  [4, 10],
  [0, 10]
]
const BOW_TIE: Ring = [
  [0, 0],
  [10, 10],
  [10, 0],
  [0, 10]
]

const clipBy = (ring: Ring, inverted = false): AcTrSpatialClipUserData => ({
  points: ring.map(([x, y]) => ({ x, y, z: 0 })),
  displayBoundary: true,
  inverted
})

let nextId = 0

/** A filled square from -20,-20 to 20,20: more than any boundary here. */
function plate() {
  const entity = new AcTrEntity(context)
  entity.objectId = `plate-${nextId++}`
  entity.layerName = '0'
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshBasicMaterial()
  )
  entity.add(mesh)
  entity.wcsBbox = new THREE.Box3(
    new THREE.Vector3(-20, -20, 0),
    new THREE.Vector3(20, 20, 0)
  )
  return entity
}

/** An open or closed line. */
function polyline(...points: Ring) {
  const entity = new AcTrEntity(context)
  entity.objectId = `line-${nextId++}`
  entity.layerName = '0'
  const ends = points.slice(1).flatMap((p, i) => [points[i], p])
  const geometry = new THREE.BufferGeometry().setFromPoints(
    ends.map(([x, y]) => new THREE.Vector3(x, y, 0))
  )
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial())
  entity.add(lines)
  entity.wcsBbox = new THREE.Box3().setFromObject(lines)
  return entity
}

function insert(
  content: AcTrEntity[],
  clip?: AcTrSpatialClipUserData,
  matrix?: THREE.Matrix4
) {
  const group = new AcTrGroup(content, context)
  group.objectId = `insert-${nextId++}`
  group.layerName = '0'
  if (matrix) {
    group.applyMatrix(matrix as never)
  }
  group.userData.spatialClip = clip
  return group
}

const move = (x: number, y: number) =>
  new THREE.Matrix4().makeTranslation(x, y, 0)

function triangles(root: THREE.Object3D) {
  root.updateMatrixWorld(true)
  const result: THREE.Triangle[] = []
  root.traverse(object => {
    const { geometry } = object as THREE.Mesh
    if (!geometry) {
      return
    }
    const position = geometry.getAttribute('position')
    const index = geometry.index
    const at = (i: number) =>
      new THREE.Vector3()
        .fromBufferAttribute(position, index ? index.getX(i) : i)
        .applyMatrix4(object.matrixWorld)
    const count = index ? index.count : position.count
    for (let i = 0; i < count; i += 3) {
      result.push(new THREE.Triangle(at(i), at(i + 1), at(i + 2)))
    }
  })
  return result
}

const area = (root: THREE.Object3D) =>
  triangles(root).reduce((sum, t) => sum + t.getArea(), 0)
const isVisible = (root: THREE.Object3D, x: number, y: number) =>
  triangles(root).some(t => t.containsPoint(new THREE.Vector3(x, y, 0)))

const boxOf = ({ min, max }: THREE.Box3) =>
  [min.x, min.y, max.x, max.y].map(v => Math.round(v * 1e3) / 1e3 + 0)

describe('AcTrGroup.applySpatialClip', () => {
  it('cuts by a rectangle', () => {
    const group = insert([plate()], clipBy(RECTANGLE), move(100, 0))
    group.applySpatialClip()
    expect(area(group)).toBeCloseTo(100)
    expect(isVisible(group, 105, 5)).toBe(true)
    expect(boxOf(group.wcsBbox)).toEqual([100, 0, 110, 10])
    expect(group.wcsChildBoxes).toHaveLength(1)
  })

  it('shows all of an L', () => {
    const group = insert([plate()], clipBy(L_SHAPE))
    group.applySpatialClip()
    expect(area(group)).toBeCloseTo(64)
    expect(isVisible(group, 9, 2)).toBe(true)
    expect(isVisible(group, 2, 9)).toBe(true)
    expect(isVisible(group, 7, 7)).toBe(false)
  })

  it('applies the even-odd rule to a bow tie', () => {
    const group = insert([plate()], clipBy(BOW_TIE))
    group.applySpatialClip()
    expect(area(group)).toBeCloseTo(50)
    expect(isVisible(group, 1, 5)).toBe(true)
    expect(isVisible(group, 5, 1)).toBe(false)
  })

  it('keeps the outside of an inverted clip', () => {
    const group = insert([plate()], clipBy(L_SHAPE, true))
    group.applySpatialClip()
    expect(area(group)).toBeCloseTo(1600 - 64)
    expect(isVisible(group, 7, 7)).toBe(true)
    expect(isVisible(group, 2, 2)).toBe(false)
    expect(boxOf(group.wcsBbox)).toEqual([-20, -20, 20, 20])
  })

  it('cuts every copy of a MINSERT by one boundary', () => {
    const copies = [0, 40].map(x => insert([plate()], undefined, move(x, 0)))
    const group = insert(copies, {
      ...clipBy([
        [10, 0],
        [30, 0],
        [30, 10],
        [10, 10]
      ])
    })
    group.applySpatialClip()
    expect(area(group)).toBeCloseTo(200)
    expect(boxOf(group.wcsBbox)).toEqual([10, 0, 30, 10])
    expect(group.wcsChildBoxes).toHaveLength(2)
  })

  it('cuts a clipped INSERT inside a block without being asked', () => {
    const inner = insert([plate()], clipBy(L_SHAPE), move(5, 0))
    const outer = insert([inner], undefined, move(100, 0))
    expect(area(outer)).toBeCloseTo(64)
    expect(isVisible(outer, 106, 1)).toBe(true)
    expect(isVisible(outer, 112, 7)).toBe(false)
    expect(boxOf(outer.wcsBbox)).toEqual([105, 0, 115, 10])
  })

  it('applies nested clips level by level, each in its own space', () => {
    const quarterTurn = new THREE.Matrix4().makeRotationZ(Math.PI / 2)
    const first = insert([plate()], clipBy(L_SHAPE), quarterTurn)
    // The turned L takes x from -10 to 0 and y from 0 to 10.
    const second = insert(
      [first, plate()],
      clipBy([
        [-10, 0],
        [-5, 0],
        [-5, 10],
        [-10, 10]
      ]),
      new THREE.Matrix4().makeScale(-2, 2, 1)
    )
    // Mirrored and twice as large: x from 10 to 20, y from 0 to 20.
    const third = insert([second], clipBy(BOW_TIE.map(([x, y]) => [x * 2, y])))
    third.applySpatialClip()
    expect(boxOf(third.wcsBbox)).toEqual([10, 0, 20, 10])
    // The plate shows half of the bow tie, the L what of it is under y = 8.
    const [ofL, ofPlate] = third.children.map(area)
    expect(ofPlate).toBeCloseTo(50)
    expect(ofL).toBeCloseTo(50 - 4)
  })

  it('cuts an INSERT that stands upright in its own plane', () => {
    // An elevation: the X axis stays, the Y axis of the block points up.
    const upright = new THREE.Matrix4()
      .makeRotationX(Math.PI / 2)
      .setPosition(100, 7, 0)
    const group = insert([plate()], clipBy(L_SHAPE), upright)
    group.applySpatialClip()
    expect(area(group)).toBeCloseTo(64)
    expect(boxOf(group.wcsBbox)).toEqual([100, 7, 110, 7])
    expect(group.wcsChildBoxes).toHaveLength(1)

    // The same as an array: the boundary comes in the space of the array.
    const array = insert([insert([plate()], undefined, upright)], {
      points: clipBy(L_SHAPE).points.map(p => ({ x: 100 + p.x, y: 7, z: p.y }))
    })
    array.applySpatialClip()
    expect(area(array)).toBeCloseTo(64)
    expect(boxOf(array.wcsBbox)).toEqual([100, 7, 110, 7])
  })

  it('keeps the boxes of lines when text is drawn later', async () => {
    const group = insert(
      [plate(), new AcTrTestText([5, 10])],
      clipBy(RECTANGLE)
    )
    group.applySpatialClip()
    await group.asyncDraw()
    expect(group.wcsChildBoxes.map(b => [b.minX, b.maxX, b.maxY])).toEqual([
      [0, 10, 10],
      [4, 10, 2]
    ])
  })

  it('cuts lines the boundary was drawn along', () => {
    // Axes that go on past the corners, missed by the rounding of a vertex.
    const off = 1e-9
    const group = insert(
      [
        polyline([-off, -100], [-off, 100]),
        polyline([10 + off, -100], [10 + off, 100]),
        polyline([-100, -off], [100, -off]),
        polyline([-100, 10 + off], [100, 10 + off])
      ],
      clipBy(RECTANGLE)
    )
    group.applySpatialClip()
    expect(group.children).toHaveLength(4)
    for (const line of group.children) {
      const { min, max } = new THREE.Box3().setFromObject(line)
      expect(min.distanceTo(max)).toBeCloseTo(10, 3)
    }
    expect(boxOf(group.wcsBbox)).toEqual([0, 0, 10, 10])
  })

  it('keeps the shared side of an outline next to the boundary', () => {
    const next: Ring = [
      [10, 2],
      [30, 2],
      [30, 8],
      [10, 8],
      [10, 2]
    ]
    const group = insert([polyline(...next)], clipBy(RECTANGLE))
    group.applySpatialClip()
    expect(boxOf(new THREE.Box3().setFromObject(group))).toEqual([10, 2, 10, 8])
    expect(boxOf(group.wcsBbox)).toEqual([10, 2, 10, 8])
  })

  it('leaves a block template and its other INSERTs whole', () => {
    const template = insert([plate()])
    const [clipped, whole] = [0, 1].map(() => template.fastDeepClone())
    clipped.userData.spatialClip = clipBy(RECTANGLE)
    clipped.applySpatialClip()
    expect(area(clipped)).toBeCloseTo(100)
    expect(area(whole)).toBeCloseTo(1600)
    expect(area(template)).toBeCloseTo(1600)
    expect(boxOf(whole.wcsBbox)).toEqual([-20, -20, 20, 20])
  })

  it('cuts once', () => {
    const group = insert([plate()], clipBy(RECTANGLE))
    group.applySpatialClip()
    const { geometry } = group.children[0] as THREE.Mesh
    group.applySpatialClip()
    expect((group.children[0] as THREE.Mesh).geometry).toBe(geometry)
    expect(group.userData.spatialClip).toBeDefined()
  })

  it('does not cut a copy of a cut INSERT again', () => {
    const cut = jest.spyOn(AcTrGroup.prototype, 'clipToRegion')
    const group = insert([plate()], clipBy(RECTANGLE))
    group.applySpatialClip()
    group.applySpatialClip()
    const copy = group.fastDeepClone()
    copy.applySpatialClip()
    expect(cut).toHaveBeenCalledTimes(1)
    expect(area(copy)).toBeCloseTo(100)
    cut.mockRestore()
  })

  it('owns the geometry it has cut from a block template', () => {
    const template = insert([plate()])
    const inside = clipBy([
      [-50, -50],
      [50, -50],
      [50, 50],
      [-50, 50]
    ])
    const shares = (clip: AcTrSpatialClipUserData) => {
      const copy = template.fastDeepClone()
      copy.children[0].userData.sharesTemplateGeometry = true
      copy.userData.spatialClip = clip
      copy.applySpatialClip()
      return copy.children[0].userData.sharesTemplateGeometry
    }
    expect(shares(clipBy(RECTANGLE))).toBe(false)
    expect(shares(inside)).toBe(true)
  })

  it('leaves nothing of content outside the boundary', () => {
    const group = insert(
      [plate()],
      clipBy(RECTANGLE.map(([x, y]) => [x + 50, y]))
    )
    group.applySpatialClip()
    expect(group.children).toHaveLength(0)
    expect(group.wcsChildBoxes).toHaveLength(0)
    expect(group.wcsBbox.isEmpty()).toBe(true)
    // Boxes are taken from the sources again when late text is drawn.
    group.refreshWcsChildBoxesFromChildren()
    expect(group.wcsChildBoxes).toHaveLength(0)
  })

  it('puts the result into common batches', () => {
    const group = insert([plate()], clipBy(L_SHAPE))
    group.applySpatialClip()
    const entity = new AcTrEntity(context)
    entity.objectId = 'fragment'
    entity.layerName = '0'
    entity.userData.spatialClip = group.userData.spatialClip
    entity.add(...group.children)

    const batches = new AcTrBatchedGroup()
    batches.addEntity(entity)
    expect(batches.stats.unbatched.count).toBe(0)
    expect(batches.hasEntity('fragment')).toBe(true)
  })
})

/** Glyphs are squares of 2 x 2 at the given places. */
class AcTrTestText extends AcTrGlyphEntity {
  constructor(private readonly places: number[]) {
    super(
      context,
      { color: 7, layer: '0' } as never,
      { font: 'arial', widthFactor: 1 } as never
    )
    this.objectId = `text-${nextId++}`
    this.layerName = '0'
  }

  override fastDeepClone() {
    const clone = new AcTrTestText(this.places)
    clone.copyGlyphIdentity(this)
    return clone
  }

  protected getDrawPosition() {
    return { x: 0, y: 0, z: 0 }
  }

  protected renderSync(_renderer: AcTrMTextRenderer): MTextObject {
    const rendered = new THREE.Group()
    const geometry = new THREE.PlaneGeometry(2, 2)
    rendered.userData[MESH_GLYPH_PLACEMENTS_USERDATA] = this.places.map(x => ({
      geometry,
      matrixElements: move(x, 1).toArray()
    }))
    rendered.userData.meshGlyphMaterial = new THREE.MeshBasicMaterial()
    const last = Math.max(...this.places)
    return Object.assign(rendered, {
      box: new THREE.Box3(
        new THREE.Vector3(Math.min(...this.places) - 1, 0, 0),
        new THREE.Vector3(last + 1, 2, 0)
      ),
      createLayoutData: () => ({ lines: [], chars: [] })
    }) as unknown as MTextObject
  }

  protected async renderAsync(renderer: AcTrMTextRenderer) {
    return this.renderSync(renderer)
  }

  protected describeRenderFailure() {
    return 'test'
  }
}

describe('text in a clipped INSERT', () => {
  beforeEach(() => mockBatched.clear())

  const batchedPlaces = () => [...mockBatched.values()].flat()

  it('is cut when its glyphs are drawn after the INSERT', async () => {
    const text = new AcTrTestText([-5, 0, 5, 10, 15])
    const group = insert([text], clipBy(RECTANGLE), move(100, 0))
    group.applySpatialClip()
    expect(batchedPlaces()).toEqual([])

    await group.asyncDraw()
    // Whole glyphs stay instanced, those on the boundary become cut meshes.
    expect(batchedPlaces()).toEqual([105])
    expect(area(group)).toBeCloseTo(2 + 2)
    expect(isVisible(group, 100.5, 1)).toBe(true)
    expect(isVisible(group, 99.5, 1)).toBe(false)
    expect(boxOf(group.wcsBbox)).toEqual([100, 0, 110, 2])
  })

  it('is cut in an INSERT with a Z scale of zero', async () => {
    const group = insert(
      [new AcTrTestText([-5, 0, 5, 10, 15]), plate()],
      clipBy(RECTANGLE),
      move(100, 0).scale(new THREE.Vector3(1, 1, 0))
    )
    group.applySpatialClip()
    await group.asyncDraw()
    expect(batchedPlaces()).toEqual([105])
    expect(area(group)).toBeCloseTo(100 + 2 + 2)
    expect(boxOf(group.wcsBbox)).toEqual([100, 0, 110, 10])
  })

  it('is cut again when it is drawn again', async () => {
    const group = insert(
      [new AcTrTestText([-5, 0, 5, 10])],
      clipBy(RECTANGLE),
      move(100, 0)
    )
    group.applySpatialClip()
    await group.asyncDraw()
    const text = group.children[0] as AcTrTestText
    await text.asyncDraw()
    expect(batchedPlaces()).toEqual([105])
    expect(area(group)).toBeCloseTo(2 + 2)
  })

  it('keeps the clips of all levels, also in a copy of the block', async () => {
    const inner = insert(
      [new AcTrTestText([0, 5, 10])],
      clipBy(RECTANGLE),
      move(3, 0)
    )
    const template = insert([inner])
    const outer = template.fastDeepClone()
    outer.applyMatrix(move(100, 0) as never)
    // In the space of the outer INSERT the text now takes 3 to 13.
    outer.userData.spatialClip = clipBy(RECTANGLE)
    outer.applySpatialClip()
    await outer.asyncDraw()
    expect(batchedPlaces()).toEqual([108])
    expect(area(outer)).toBeCloseTo(2)
    expect(boxOf(outer.wcsBbox)).toEqual([103, 0, 110, 2])
  })

  it('leaves no box when all of it is outside', async () => {
    const group = insert([new AcTrTestText([20, 30])], clipBy(RECTANGLE))
    group.applySpatialClip()
    await group.asyncDraw()
    expect(batchedPlaces()).toEqual([])
    expect(group.wcsChildBoxes).toHaveLength(0)
    expect(area(group)).toBe(0)
  })

  it('leaves no box when only the space between letters is visible', async () => {
    const group = insert([new AcTrTestText([-5, 15])], clipBy(RECTANGLE))
    group.applySpatialClip()
    await group.asyncDraw()
    expect(batchedPlaces()).toEqual([])
    expect(group.wcsBbox.isEmpty()).toBe(true)
  })
})
