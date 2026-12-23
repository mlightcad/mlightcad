import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'

import {
  AcTrBatchedGroup,
  actrClearDrawOrderZAllocator,
  actrLookupEntityDrawOrderZ,
  actrReserveEntityDrawOrderZ,
  actrSetDrawOrderZAllocator
} from '../src/batch/AcTrBatchedGroup'
import { AcTrBatchedLine } from '../src/batch/AcTrBatchedLine'
import { AcTrBatchedMesh } from '../src/batch/AcTrBatchedMesh'
import { ACTR_DRAW_ORDER_KEY_ATTRIBUTE } from '../src/batch/AcTrDrawOrderKey'
import { actrGetDrawOrderKeyExtent } from '../src/batch/AcTrDrawOrderZ'
import { AcTrLine } from '../src/object/AcTrLine'
import {
  buildLineGeometry,
  buildPointGeometry
} from '../src/object/AcTrLineGeometryBuilder'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import { setMaterialMetadata } from '../src/style/AcTrMaterialMetadata'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util'

const defaultTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()

describe('AcTrBatchedGroup direct line append', () => {
  it('registers objectId and supports visibility / remove', () => {
    const material = new THREE.LineBasicMaterial({ color: 0xff0000 })
    const built = buildLineGeometry(
      [
        { x: 0, y: 0, z: 0 },
        { x: 10, y: 0, z: 0 }
      ],
      material
    )
    expect(built).not.toBeNull()
    if (!built) return
    const group = new AcTrBatchedGroup()

    expect(
      group.appendLineGeometry(
        built.geometry as THREE.BufferGeometry,
        material,
        built.worldOffset,
        {
          objectId: 'line-1',
          visible: true
        }
      )
    ).toBe(true)
    built.geometry.dispose()

    expect(group.hasEntity('line-1')).toBe(true)
    expect(group.getEntityIds()).toEqual(['line-1'])
    expect(group.setEntityVisible('line-1', false)).toBe(true)
    expect(group.getEntityVisible('line-1')).toBe(false)
    expect(group.removeEntity('line-1')).toBe(true)
    expect(group.hasEntity('line-1')).toBe(false)
    expect(group.getEntityIds()).toEqual([])
  })

  it('skips append when visible is false', () => {
    const material = new THREE.LineBasicMaterial()
    const built = buildLineGeometry(
      [
        { x: 0, y: 0, z: 0 },
        { x: 1, y: 0, z: 0 }
      ],
      material
    )
    expect(built).not.toBeNull()
    if (!built) return
    const group = new AcTrBatchedGroup()

    expect(
      group.appendLineGeometry(
        built.geometry as THREE.BufferGeometry,
        material,
        built.worldOffset,
        {
          objectId: 'hidden',
          visible: false
        }
      )
    ).toBe(false)
    built.geometry.dispose()
    expect(group.hasEntity('hidden')).toBe(false)
  })

  it('merges direct-append geometry into the same batch as addEntity(AcTrLine)', () => {
    const styleManager = new AcTrStyleManager()
    const context = new AcTrRenderContext(styleManager)
    const material = styleManager.getLineMaterial(defaultTraits, false)

    const built = buildLineGeometry(
      [
        { x: 0, y: 0, z: 0 },
        { x: 5, y: 0, z: 0 }
      ],
      material
    )
    expect(built).not.toBeNull()
    if (!built) return
    const group = new AcTrBatchedGroup()
    group.appendLineGeometry(
      built.geometry as THREE.BufferGeometry,
      material,
      built.worldOffset,
      { objectId: 'direct-1' }
    )
    built.geometry.dispose()

    const line = new AcTrLine(
      [
        { x: 10, y: 0, z: 0 },
        { x: 15, y: 0, z: 0 }
      ],
      defaultTraits,
      context,
      false
    )
    line.objectId = 'legacy-1'
    line.visible = true
    group.addEntity(line)
    line.dispose()

    expect(group.hasEntity('direct-1')).toBe(true)
    expect(group.hasEntity('legacy-1')).toBe(true)

    let lineBatchCount = 0
    group.traverse(child => {
      if (child instanceof THREE.LineSegments) {
        lineBatchCount++
      }
    })
    expect(lineBatchCount).toBe(1)
  })

  it('appends fat-line geometry into LineSegments2 batches', () => {
    const material = new LineMaterial({ color: 0xffffff, linewidth: 2 })
    const built = buildLineGeometry(
      [
        { x: 0, y: 0, z: 0 },
        { x: 8, y: 0, z: 0 }
      ],
      material
    )
    expect(built).not.toBeNull()
    if (!built) return
    expect(built.kind).toBe('fat')

    const group = new AcTrBatchedGroup()
    expect(
      group.appendLine2Geometry(
        built.geometry as import('three/examples/jsm/lines/LineSegmentsGeometry.js').LineSegmentsGeometry,
        material,
        built.worldOffset,
        { objectId: 'fat-1' }
      )
    ).toBe(true)
    built.geometry.dispose()
    expect(group.hasEntity('fat-1')).toBe(true)
    material.dispose()
  })

  it('appends point geometry into point batches', () => {
    const material = new THREE.PointsMaterial({ color: 0xff0000 })
    const built = buildPointGeometry({ x: 5, y: 6, z: 0 }, material)
    const group = new AcTrBatchedGroup()

    expect(
      group.appendPointGeometry(built.geometry, material, built.worldOffset, {
        objectId: 'pt-1',
        position: built.position
      })
    ).toBe(true)
    built.geometry.dispose()

    expect(group.hasEntity('pt-1')).toBe(true)
    expect(group.removeEntity('pt-1')).toBe(true)
    material.dispose()
  })

  it('appends mesh geometry with draw-order renderOrder', () => {
    const material = new THREE.MeshBasicMaterial({ color: 0x00ff00 })
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 0, 1, 0], 3)
    )
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1))

    const group = new AcTrBatchedGroup()
    expect(
      group.appendMeshGeometry(
        geometry,
        material,
        new THREE.Vector3(50, 50, 0),
        {
          objectId: 'mesh-1'
        }
      )
    ).toBe(true)
    geometry.dispose()

    expect(group.hasEntity('mesh-1')).toBe(true)
    group.removeEntity('mesh-1')
    material.dispose()
  })
})

describe('AcTrBatchedGroup hatch-tier draw order', () => {
  afterEach(() => actrClearDrawOrderZAllocator())

  function triangle() {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 0, 1, 0], 3)
    )
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1))
    return geometry
  }

  function fillMaterial(color: number, drawOrder: number) {
    const material = new THREE.MeshBasicMaterial({ color })
    setMaterialMetadata(material, { drawOrder })
    return material
  }

  /** The one batch holding `color`'s geometry. */
  function findBatch(group: AcTrBatchedGroup, color: number) {
    let found: AcTrBatchedMesh | undefined
    group.traverse(object => {
      if (!(object instanceof AcTrBatchedMesh)) return
      const material = object.material as THREE.MeshBasicMaterial
      if (material.color?.getHex() === color) found = object
    })
    return found!
  }

  /** Draw-order key of the single slot in `color`'s batch. */
  function batchKey(group: AcTrBatchedGroup, color: number) {
    return findBatch(group, color).getDrawOrderKeyAt(0)
  }

  it('keeps coplanar fills at their real Z and orders them by key only', () => {
    let next = 0
    actrSetDrawOrderZAllocator(() => (next += 1))
    const group = new AcTrBatchedGroup()
    const fill = fillMaterial(0xff0000, 0)
    const geometry = triangle()
    group.appendMeshGeometry(geometry, fill, new THREE.Vector3(5, 6, 0), {
      objectId: 'fill'
    })
    geometry.dispose()

    const batch = findBatch(group, 0xff0000)
    const box = new THREE.Box3().setFromObject(batch)
    expect(box.min.z).toBe(0)
    expect(box.max.z).toBe(0)
    const keys = batch.geometry.getAttribute(
      ACTR_DRAW_ORDER_KEY_ATTRIBUTE
    ) as THREE.BufferAttribute
    expect(keys.getX(0)).toBe(1)
    expect(actrGetDrawOrderKeyExtent()).toEqual({ min: 0, max: 1 })
  })

  it('orders hatches and linework purely by entity draw order without a negative hatch tier', () => {
    let next = 0
    actrSetDrawOrderZAllocator(() => next++)
    const group = new AcTrBatchedGroup()
    const white = fillMaterial(0xffffff, 0)
    const ink = fillMaterial(0x000000, 0)
    const green = fillMaterial(0x00ff00, 0)
    // White fill -> black linework -> green fill above the linework.
    for (const [id, material] of [
      ['panel', white],
      ['text', ink],
      ['overlayHatch', green]
    ] as const) {
      const geometry = triangle()
      group.appendMeshGeometry(geometry, material, new THREE.Vector3(), {
        objectId: id
      })
      geometry.dispose()
    }

    const panelZ = batchKey(group, 0xffffff)
    const textZ = batchKey(group, 0x000000)
    const overlayHatchZ = batchKey(group, 0x00ff00)
    expect(textZ).toBeGreaterThan(panelZ)
    expect(overlayHatchZ).toBeGreaterThan(textZ)
  })

  it('updates entity draw-order keys in place without rebuilding geometry', () => {
    let next = 0
    actrSetDrawOrderZAllocator(() => next++)
    const group = new AcTrBatchedGroup()
    const boundary = fillMaterial(0xffffff, 0)
    const hatch = fillMaterial(0x00ff00, 0)
    for (const [id, material] of [
      ['boundary', boundary],
      ['hatch', hatch]
    ] as const) {
      const geometry = triangle()
      group.appendMeshGeometry(geometry, material, new THREE.Vector3(), {
        objectId: id
      })
      geometry.dispose()
    }

    expect(batchKey(group, 0xffffff)).toBe(0)
    expect(batchKey(group, 0x00ff00)).toBe(1)

    // Send hatch behind boundary in place (e.g. HPDRAWORDER = 3).
    group.setEntityDrawOrderKey('hatch', 0)
    group.setEntityDrawOrderKey('boundary', 1)

    expect(batchKey(group, 0x00ff00)).toBe(0)
    expect(batchKey(group, 0xffffff)).toBe(1)
  })
})

describe('AcTrBatchedGroup reserved draw-order bands', () => {
  afterEach(() => actrClearDrawOrderZAllocator())

  it('keeps iteration order when an earlier entity commits after a direct append', () => {
    let next = 0
    actrSetDrawOrderZAllocator(() => (next += 1))
    const styleManager = new AcTrStyleManager()
    const context = new AcTrRenderContext(styleManager)
    const material = styleManager.getLineMaterial(defaultTraits, false)
    const group = new AcTrBatchedGroup()

    // Iteration: the async entity comes first, the direct line second.
    actrReserveEntityDrawOrderZ('async-1')
    actrReserveEntityDrawOrderZ('direct-1')
    const built = buildLineGeometry(
      [
        { x: 0, y: 0, z: 0 },
        { x: 5, y: 0, z: 0 }
      ],
      material
    )
    expect(built).not.toBeNull()
    if (!built) return
    group.appendLineGeometry(
      built.geometry as THREE.BufferGeometry,
      material,
      built.worldOffset,
      { objectId: 'direct-1' }
    )
    built.geometry.dispose()

    // The async entity finishes later and commits after the direct line.
    const line = new AcTrLine(
      [
        { x: 0, y: 1, z: 0 },
        { x: 5, y: 1, z: 0 }
      ],
      defaultTraits,
      context,
      false
    )
    line.objectId = 'async-1'
    line.visible = true
    group.addEntity(line)
    line.dispose()

    const keys = new Map<string, number>()
    group.traverse(child => {
      if (!(child instanceof AcTrBatchedLine)) return
      for (let id = 0; id < child.mappingStats.count; id++) {
        const objectId = (child.getGeometryRangeAt(id) as { objectId?: string })
          .objectId
        if (objectId) keys.set(objectId, child.getDrawOrderKeyAt(id))
      }
    })
    expect(keys.get('async-1')).toBe(1)
    expect(keys.get('direct-1')).toBe(2)
  })

  it('does not move a band that is already registered', () => {
    let next = 0
    actrSetDrawOrderZAllocator(() => (next += 1))
    actrReserveEntityDrawOrderZ('a')
    actrReserveEntityDrawOrderZ('a')
    expect(actrLookupEntityDrawOrderZ('a')).toBe(1)
    expect(next).toBe(1)
  })

  it('is a no-op without an allocator', () => {
    actrReserveEntityDrawOrderZ('a')
    expect(actrLookupEntityDrawOrderZ('a')).toBeUndefined()
  })
})
