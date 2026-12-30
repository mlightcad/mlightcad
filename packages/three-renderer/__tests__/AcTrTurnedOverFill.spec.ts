import * as THREE from 'three'

import { AcTrBatchedGroup } from '../src/batch/AcTrBatchedGroup'
import { AcTrEntity } from '../src/object/AcTrEntity'
import { AcTrGroupCompactor } from '../src/object/AcTrGroupCompactor'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import {
  AcTrMatrixUtil,
  AcTrSubEntityTraitsUtil,
  getSceneDrawableUserData
} from '../src/util'

/** INSERT with the normal 0,0,-1: the X axis points to the left. */
const turned = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, 0, -1)
)
const scaled = (x: number, y: number, z: number) =>
  new THREE.Matrix4().makeScale(x, y, z)

const placements: [string, THREE.Matrix4][] = [
  ['normal 0,0,1', scaled(1, 1, 1)],
  ['X scale -1', scaled(-1, 1, 1)],
  ['Z scale -1', scaled(1, 1, -1)],
  ['all scales -1', scaled(-1, -1, -1)],
  ['normal 0,0,-1', turned],
  ['normal 0,0,-1, X scale -1', turned.clone().multiply(scaled(-1, 1, 1))],
  ['normal 0,0,-1, Z scale -1', turned.clone().multiply(scaled(1, 1, -1))]
]

const context = new AcTrRenderContext()

/** Solid fill of one triangle that faces up. */
function createFill(matrix: THREE.Matrix4) {
  const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
  traits.fillType = { solidFill: true, patternAngle: 0, definitionLines: [] }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([1, 0, 0, 3, 0, 0, 1, 2, 0], 3)
  )
  geometry.setIndex([0, 1, 2])
  const fill = new THREE.Mesh(
    geometry,
    context.styleManager.getFillMaterial(traits)
  )
  fill.matrixAutoUpdate = false
  fill.matrix.copy(matrix)
  return fill
}

/** Adds the drawable as an entity and returns the scene group. */
function addToScene(drawable: THREE.Object3D) {
  const entity = new AcTrEntity(context)
  entity.objectId = 'insert'
  entity.add(drawable)
  const group = new AcTrBatchedGroup()
  group.addEntity(entity)
  group.updateMatrixWorld(true)
  return group
}

/**
 * Counts the triangles that are drawn and the ones that are culled when seen
 * from above. Follows three.js: the winding is reversed by the determinant of
 * the object, never by the one of an instance.
 */
function countTriangles(root: THREE.Object3D) {
  const result = { drawn: 0, culled: 0 }
  const corners = [0, 1, 2].map(() => new THREE.Vector3())
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    const { index, attributes } = object.geometry as THREE.BufferGeometry
    const side = (object.material as THREE.Material).side
    const instances = object as unknown as THREE.InstancedMesh
    const matrix = object.matrixWorld.clone()
    if (instances.isInstancedMesh) {
      const instance = new THREE.Matrix4()
      instances.getMatrixAt(0, instance)
      matrix.multiply(instance)
    }
    for (let i = 0; i + 2 < index!.count; i += 3) {
      const [a, b, c] = corners.map((corner, j) =>
        corner
          .fromBufferAttribute(attributes.position, index!.getX(i + j))
          .applyMatrix4(matrix)
      )
      let area = b.sub(a).cross(c.sub(a)).z
      if (area === 0) continue
      if (object.matrixWorld.determinant() < 0) area = -area
      if (side === THREE.DoubleSide || area > 0 === (side === THREE.FrontSide))
        result.drawn++
      else result.culled++
    }
  })
  return result
}

/** Clicks the fill from above. */
function isClicked(group: AcTrBatchedGroup, matrix: THREE.Matrix4) {
  const eye = new THREE.Vector3(1.5, 0.5, 0).applyMatrix4(matrix).setZ(10)
  const down = new THREE.Vector3(0, 0, -1)
  return group.isIntersectWith('insert', new THREE.Raycaster(eye, down))
}

describe('fills of a turned-over INSERT', () => {
  describe.each(placements)('%s', (_name, matrix) => {
    it('draws and picks a batched fill', () => {
      const group = addToScene(createFill(matrix))
      expect(countTriangles(group)).toEqual({ drawn: 1, culled: 0 })
      expect(isClicked(group, matrix)).toBe(true)
    })

    it('draws and picks a fill shared by the inserts of a block', () => {
      const fill = createFill(matrix)
      getSceneDrawableUserData(fill).sharesTemplateGeometry = true
      const group = addToScene(fill)
      expect(countTriangles(group)).toEqual({ drawn: 1, culled: 0 })
      expect(isClicked(group, matrix)).toBe(true)
    })

    it('draws and picks an unbatched fill', () => {
      const fill = createFill(matrix)
      getSceneDrawableUserData(fill).noBatch = true
      const group = addToScene(fill)
      expect(countTriangles(group)).toEqual({ drawn: 1, culled: 0 })
      expect(isClicked(group, matrix)).toBe(true)
    })

    it('draws and picks a fill of an unbatched INSERT', () => {
      const entity = new AcTrEntity(context)
      entity.objectId = 'insert'
      entity.userData.annotationScale = {
        drawnScaleFactor: 1,
        supportedScaleFactors: [1],
        supportedScaleNames: ['1:1']
      }
      entity.add(createFill(matrix))
      const group = new AcTrBatchedGroup()
      group.addEntity(entity)
      group.updateMatrixWorld(true)
      expect(countTriangles(group)).toEqual({ drawn: 1, culled: 0 })
      expect(isClicked(group, matrix)).toBe(true)
    })

    it('draws the fills of nested inserts', () => {
      const block = new THREE.Group()
      block.add(createFill(matrix), createFill(scaled(1, 1, 1)))
      AcTrGroupCompactor.compact(block)
      expect(countTriangles(addToScene(block))).toEqual({ drawn: 2, culled: 0 })
    })
  })

  it('merges the fills of ordinary and mirrored nested inserts', () => {
    const block = new THREE.Group()
    block.add(createFill(scaled(1, 1, 1)), createFill(scaled(-1, 1, 1)))
    AcTrGroupCompactor.compact(block)
    expect(block.children).toHaveLength(1)
  })

  it('draws nested vertical inserts that the outer INSERT lays flat', () => {
    // Two quarter turns about X: the normal is 0,0,-1 only after both
    const quarter = new THREE.Matrix4().makeRotationX(Math.PI / 2)
    const block = new THREE.Group()
    block.add(createFill(quarter), createFill(quarter))
    AcTrGroupCompactor.compact(block)
    block.applyMatrix4(quarter)
    expect(countTriangles(addToScene(block))).toEqual({ drawn: 2, culled: 0 })
  })

  it.each([
    ['equal scales', scaled(1, 1, 1), false],
    ['X scale -1', scaled(-1, 1, 1), true],
    ['Y scale 1e-6', scaled(1, 1e-6, 1), false]
  ])('keeps the front of a vertical INSERT, %s', (_name, scale, turnedOver) => {
    // The area in plan is only a rounding error here, with any sign
    for (let direction = 5; direction < 360; direction += 10) {
      const angle = THREE.MathUtils.degToRad(direction)
      const normal = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0)
      const x = new THREE.Vector3(0, 0, 1).cross(normal).normalize()
      const y = normal.clone().cross(x).normalize()
      for (let rotation = 0; rotation < 360; rotation += 10) {
        const matrix = new THREE.Matrix4()
          .makeBasis(x, y, normal)
          .multiply(scale)
          .multiply(
            new THREE.Matrix4().makeRotationZ(
              THREE.MathUtils.degToRad(rotation)
            )
          )
        expect(AcTrMatrixUtil.isTurnedOver(matrix)).toBe(turnedOver)
      }
    }
  })

  it('keeps the double-sided material of a 3D mesh', () => {
    const mesh = createFill(turned)
    mesh.material = mesh.material.clone()
    mesh.material.side = THREE.DoubleSide
    getSceneDrawableUserData(mesh).noBatch = true
    const sides: THREE.Side[] = []
    addToScene(mesh).traverse(object => {
      if (object instanceof THREE.Mesh) sides.push(object.material.side)
    })
    expect(sides).toEqual([THREE.DoubleSide])
  })
})
