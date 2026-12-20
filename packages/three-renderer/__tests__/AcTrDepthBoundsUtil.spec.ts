import * as THREE from 'three'

import { actrUnionFitBoundingBox } from '../src/util/AcTrDepthBoundsUtil'

describe('actrUnionFitBoundingBox', () => {
  it('unions XY from a corrupt-Z slot without taking its Z', () => {
    const target = new THREE.Box3()
    const sane = new THREE.Box3(
      new THREE.Vector3(0, 0, 12),
      new THREE.Vector3(10, 4, 12)
    )
    const corrupt = new THREE.Box3(
      new THREE.Vector3(20, -1, 1.2141680576410807e83),
      new THREE.Vector3(30, 5, 1.2141680576410807e83)
    )
    const infinite = new THREE.Box3(
      new THREE.Vector3(40, 0, Infinity),
      new THREE.Vector3(50, 1, Infinity)
    )

    actrUnionFitBoundingBox(target, corrupt)
    expect(target.min.x).toBe(20)
    expect(target.max.x).toBe(30)
    expect(target.min.z).toBe(0)
    expect(target.max.z).toBe(0)

    actrUnionFitBoundingBox(target, sane)
    expect(target.min.x).toBe(0)
    expect(target.max.x).toBe(30)
    expect(target.min.y).toBe(-1)
    expect(target.max.y).toBe(5)
    expect(target.min.z).toBe(0)
    expect(target.max.z).toBe(12)

    actrUnionFitBoundingBox(target, infinite)
    expect(target.max.x).toBe(50)
    expect(target.max.z).toBe(12)
  })

  it('skips slots whose XY is corrupt so zoom extents stay on the drawing', () => {
    const target = new THREE.Box3()
    const sane = new THREE.Box3(
      new THREE.Vector3(0, 0, 12),
      new THREE.Vector3(10, 4, 12)
    )
    const corrupt = new THREE.Box3(
      new THREE.Vector3(1.5110753822651489e75, 5.8139644398197745e63, 0),
      new THREE.Vector3(1.5110753822651489e75, 5.8139644398197745e63, 0)
    )

    actrUnionFitBoundingBox(target, sane)
    actrUnionFitBoundingBox(target, corrupt)
    expect(target.min.x).toBe(0)
    expect(target.max.x).toBe(10)
    expect(target.min.y).toBe(0)
    expect(target.max.y).toBe(4)
    expect(target.min.z).toBe(12)
    expect(target.max.z).toBe(12)
  })

  it('keeps large-world XY near 2e9 so georeferenced drawings still fit', () => {
    const target = new THREE.Box3()
    const largeWorld = new THREE.Box3(
      new THREE.Vector3(1_000_000_000, 2_000_000_000, 0),
      new THREE.Vector3(1_000_000_010, 2_000_000_010, 0)
    )

    actrUnionFitBoundingBox(target, largeWorld)
    expect(target.min.x).toBe(1_000_000_000)
    expect(target.max.x).toBe(1_000_000_010)
    expect(target.min.y).toBe(2_000_000_000)
    expect(target.max.y).toBe(2_000_000_010)
  })
})
