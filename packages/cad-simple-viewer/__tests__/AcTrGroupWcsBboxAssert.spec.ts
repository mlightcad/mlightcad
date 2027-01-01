import {
  AcTrEntity,
  AcTrGroup,
  AcTrRenderContext
} from '@mlightcad/three-renderer'
import * as THREE from 'three'

import {
  assertGroupWcsBboxesConsistent,
  unionGroupWcsChildBoxes
} from '../src/view/AcTrGroupWcsBboxAssert'

const context = new AcTrRenderContext()

function plate(x: number) {
  const entity = new AcTrEntity(context)
  entity.objectId = `plate-${x}`
  entity.layerName = '0'
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10).translate(x, 0, 0),
    new THREE.MeshBasicMaterial()
  )
  entity.add(mesh)
  entity.wcsBbox = new THREE.Box3().setFromObject(mesh)
  return entity
}

describe('assertGroupWcsBboxesConsistent', () => {
  it('accepts a turned INSERT cut by a triangle', () => {
    const group = new AcTrGroup([plate(0), plate(10), plate(50)], context)
    group.objectId = 'insert'
    group.applyMatrix(
      new THREE.Matrix4().makeRotationZ(0.5).setPosition(100, 200, 0) as never
    )
    group.userData.spatialClip = {
      points: [
        { x: -3, y: -3 },
        { x: 12, y: -3 },
        { x: -3, y: 4 }
      ]
    }
    const whole = group.wcsBbox.clone()
    group.applySpatialClip()

    expect(group.wcsChildBoxes).toHaveLength(2)
    expect(() => assertGroupWcsBboxesConsistent(group)).not.toThrow()
    expect(whole.containsBox(unionGroupWcsChildBoxes(group))).toBe(true)
    expect(group.wcsBbox.max.x).toBeLessThan(115)
  })
})
