import * as THREE from 'three'

import {
  AcTrBatchedGroup,
  actrClearDrawOrderZAllocator,
  actrLookupEntityDrawOrderZ,
  actrSetDrawOrderZAllocator
} from '../src/batch/AcTrBatchedGroup'
import { AcTrMeshGlyphWorldBatch } from '../src/batch/AcTrMeshGlyphWorldBatch'
import { AcTrEntity } from '../src/object/AcTrEntity'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import { setMaterialMetadata } from '../src/style/AcTrMaterialMetadata'
import { getSceneDrawableUserData } from '../src/util/AcTrObjectUserData'

function meshEntity(
  objectId: string,
  color: number,
  options?: { isBackgroundFill?: boolean }
): AcTrEntity {
  const context = new AcTrRenderContext()
  const entity = new AcTrEntity(context)
  entity.objectId = objectId
  entity.layerName = '0'
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 0, 1, 0], 3)
  )
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1))
  const material = new THREE.MeshBasicMaterial({ color })
  setMaterialMetadata(material, {
    drawOrder: 0,
    isBackgroundFill: options?.isBackgroundFill === true
  })
  const mesh = new THREE.Mesh(geometry, material)
  getSceneDrawableUserData(mesh).bboxIntersectionCheck = true
  entity.add(mesh)
  return entity
}

describe('entity draw-order Z bands', () => {
  afterEach(() => actrClearDrawOrderZAllocator())

  it('reuses the IMAGE band when path-label geometry commits after a WIPEOUT', () => {
    // Mirrors commitGroupLineworkFirst: RasterImage frame packs first, then a
    // later WIPEOUT, then the deferred missing-image path label for the same
    // objectId. The late text must stay in the IMAGE band under the wipeout.
    let next = 0
    actrSetDrawOrderZAllocator(() => {
      const z = next
      next += 1
      return z
    })
    const group = new AcTrBatchedGroup()

    group.addEntity(meshEntity('B94', 0xffffff))
    expect(actrLookupEntityDrawOrderZ('B94')).toBe(0)

    group.addEntity(meshEntity('B95', 0x000000, { isBackgroundFill: true }))
    expect(actrLookupEntityDrawOrderZ('B95')).toBe(1)

    // Second commit for the same IMAGE (deferred path-label half).
    group.addEntity(meshEntity('B94', 0xcccccc))
    expect(actrLookupEntityDrawOrderZ('B94')).toBe(0)
    // No third allocator tick — text reused the IMAGE band.
    expect(next).toBe(2)

    const imageZ = actrLookupEntityDrawOrderZ('B94')!
    const wipeoutZ = actrLookupEntityDrawOrderZ('B95')!
    expect(wipeoutZ).toBeGreaterThan(imageZ)
  })

  it('elevates XCLIP / annotative plain shells via child material Z', () => {
    let next = 0
    actrSetDrawOrderZAllocator(() => {
      const z = next
      next += 1
      return z
    })

    const group = new AcTrBatchedGroup()
    // Earlier linework claims Z=0 so the shell must land above it.
    group.addEntity(meshEntity('prior', 0xffffff))

    const context = new AcTrRenderContext()
    const entity = new AcTrEntity(context)
    entity.objectId = 'xclip-insert'
    entity.layerName = '0'
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 0, 1, 0], 3)
    )
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1))
    const material = new THREE.MeshBasicMaterial({ color: 0xff0000 })
    setMaterialMetadata(material, { drawOrder: 0 })
    const mesh = new THREE.Mesh(geometry, material)
    getSceneDrawableUserData(mesh).bboxIntersectionCheck = true
    entity.add(mesh)
    entity.userData.spatialClip = {
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 }
      ],
      inverted: false
    }

    group.addEntity(entity)

    expect(actrLookupEntityDrawOrderZ('xclip-insert')).toBe(1)
    expect(group.stats.unbatched.count).toBeGreaterThan(0)

    let shellZ: number | undefined
    group.traverse(child => {
      if (child.userData?.spatialClip) {
        shellZ = child.matrix.elements[14]
        expect(child.matrixWorld.elements[14]).toBe(shellZ)
        expect(child.matrixWorldNeedsUpdate).toBe(false)
      }
    })
    expect(shellZ).toBe(1)

    geometry.dispose()
    material.dispose()
  })

  it('applies the registered entity band when flushing mesh-glyph instances', () => {
    let next = 0
    actrSetDrawOrderZAllocator(() => {
      const z = next
      next += 1
      return z
    })
    const group = new AcTrBatchedGroup()
    group.addEntity(meshEntity('B94', 0xffffff))
    group.addEntity(meshEntity('B95', 0x000000, { isBackgroundFill: true }))

    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    // depthTest off on the source material — flush must force it on.
    material.depthTest = false
    material.depthWrite = false
    const matrix = new Float64Array(
      new THREE.Matrix4().makeTranslation(10, 20, 0).elements
    )
    batch.enqueue([matrix], geometry, material, {
      objectId: 'B94',
      layerName: '0'
    })
    const fallback = new THREE.Group()
    batch.flush(fallback)

    let mesh: THREE.InstancedMesh | undefined
    fallback.traverse(obj => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        mesh = obj as THREE.InstancedMesh
      }
    })
    expect(mesh).toBeDefined()
    const mat = mesh!.material as THREE.Material
    expect(mat.depthTest).toBe(true)
    expect(mat.depthWrite).toBe(true)
    expect(mesh!.renderOrder).toBe(0)

    const instance = new THREE.Matrix4()
    mesh!.getMatrixAt(0, instance)
    const worldZ = mesh!.position.z + instance.elements[14]
    expect(worldZ).toBe(actrLookupEntityDrawOrderZ('B94'))
    expect(worldZ).toBeLessThan(actrLookupEntityDrawOrderZ('B95')!)

    batch.dispose()
    geometry.dispose()
    material.dispose()
    void group
  })
})
