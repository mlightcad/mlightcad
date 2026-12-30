import * as THREE from 'three'

import { AcTrMeshGlyphWorldBatch } from '../src/batch/AcTrMeshGlyphWorldBatch'
import { setMaterialMetadata } from '../src/style/AcTrMaterialMetadata'
import { getHighlightUserData } from '../src/util/AcTrObjectUserData'

describe('AcTrMeshGlyphWorldBatch.hasObjectId', () => {
  it('reports pending and flushed object ids', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const matrix = new Float32Array(new THREE.Matrix4().identity().elements)

    expect(batch.hasObjectId('A')).toBe(false)
    batch.enqueue([matrix], geometry, material, {
      objectId: 'A',
      layerName: '0'
    })
    expect(batch.hasObjectId('A')).toBe(true)

    batch.flush(new THREE.Group())
    expect(batch.hasObjectId('A')).toBe(true)
    expect(batch.hasObjectId('missing')).toBe(false)

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })
})

describe('AcTrMeshGlyphWorldBatch layout owner', () => {
  it('parents the same layer under different layout owners', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const matrix = new Float32Array(new THREE.Matrix4().identity().elements)

    batch.enqueue([matrix], geometry, material, {
      objectId: 'A',
      layerName: 't',
      ownerId: 'model'
    })
    batch.enqueue([matrix], geometry, material, {
      objectId: 'B',
      layerName: 't',
      ownerId: 'paper'
    })

    const modelLayer = new THREE.Group()
    const paperLayer = new THREE.Group()
    const fallback = new THREE.Group()

    batch.flush(fallback, (layerName, ownerId) => {
      expect(layerName).toBe('t')
      if (ownerId === 'model') return modelLayer
      if (ownerId === 'paper') return paperLayer
      return null
    })

    expect(batch.bucketCount).toBe(0)
    expect(modelLayer.children).toHaveLength(1)
    expect(paperLayer.children).toHaveLength(1)
    expect(modelLayer.children[0]).toBeInstanceOf(THREE.InstancedMesh)
    expect(paperLayer.children[0]).toBeInstanceOf(THREE.InstancedMesh)
    expect(modelLayer.children[0]).not.toBe(paperLayer.children[0])
    expect(fallback.children).toHaveLength(1)
    expect(fallback.children[0].children).toHaveLength(0)

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })
})

describe('AcTrMeshGlyphWorldBatch large-coordinate precision', () => {
  // CGCS2000-like translations: float32 quantizes ~0.25–2 drawing units here,
  // so absolute instance matrices would fail every sub-unit assertion below.
  const x0 = 20_000_000.25
  const y0 = 3_300_000.0625
  const dx = 3.125
  const dy = 1.5

  const makeBatch = () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const m0 = new Float64Array(
      new THREE.Matrix4().makeTranslation(x0, y0, 0).elements
    )
    const m1 = new Float64Array(
      new THREE.Matrix4().makeTranslation(x0 + dx, y0 + dy, 0).elements
    )
    batch.enqueue([m0, m1], geometry, material, {
      objectId: 'A',
      layerName: '0'
    })
    const fallback = new THREE.Group()
    batch.flush(fallback)
    fallback.updateMatrixWorld(true)
    let mesh: THREE.InstancedMesh | undefined
    fallback.traverse(obj => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        mesh = obj as THREE.InstancedMesh
      }
    })
    return { batch, geometry, material, fallback, mesh: mesh! }
  }

  it('splits the same unit glyph across distant spatial cells', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const near = new Float64Array(
      new THREE.Matrix4().makeTranslation(100, -6000, 0).elements
    )
    // SW-6420-like sheet offset: same character far outside one float32 cell.
    const far = new Float64Array(
      new THREE.Matrix4().makeTranslation(100, -28_500_000, 0).elements
    )
    const fallback = new THREE.Group()
    batch.enqueue([near], geometry, material, {
      objectId: 'near',
      layerName: '0'
    })
    batch.enqueue([far], geometry, material, {
      objectId: 'far',
      layerName: '0'
    })
    // Two pending buckets before flush (same geom/material, different cells).
    expect(batch.bucketCount).toBe(2)
    batch.flush(fallback)

    const meshes: THREE.InstancedMesh[] = []
    fallback.traverse(obj => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        meshes.push(obj as THREE.InstancedMesh)
      }
    })
    expect(meshes).toHaveLength(2)

    const world = new THREE.Matrix4()
    const instance = new THREE.Matrix4()
    fallback.updateMatrixWorld(true)
    for (const mesh of meshes) {
      mesh.getMatrixAt(0, instance)
      world.multiplyMatrices(mesh.matrixWorld, instance)
      // Rebased translation must stay tiny so float32 keeps glyph shape.
      expect(Math.abs(instance.elements[12])).toBeLessThan(1)
      expect(Math.abs(instance.elements[13])).toBeLessThan(1)
    }
    const ys = meshes.map(m => m.position.y).sort((a, b) => a - b)
    expect(ys[0]).toBeCloseTo(-28_500_000, 0)
    expect(ys[1]).toBeCloseTo(-6000, 0)

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })

  const disposeAll = (parts: ReturnType<typeof makeBatch>) => {
    parts.batch.dispose()
    parts.geometry.dispose()
    parts.material.dispose()
  }

  it('rebases instance matrices around a bucket origin for float32 precision', () => {
    const parts = makeBatch()
    const { mesh } = parts
    expect(mesh).toBeDefined()

    const instance = new THREE.Matrix4()
    const world = new THREE.Matrix4()
    mesh.getMatrixAt(0, instance)
    world.multiplyMatrices(mesh.matrixWorld, instance)
    expect(Math.abs(world.elements[12] - x0)).toBeLessThan(1e-3)
    expect(Math.abs(world.elements[13] - y0)).toBeLessThan(1e-3)

    mesh.getMatrixAt(1, instance)
    world.multiplyMatrices(mesh.matrixWorld, instance)
    expect(Math.abs(world.elements[12] - (x0 + dx))).toBeLessThan(1e-3)
    expect(Math.abs(world.elements[13] - (y0 + dy))).toBeLessThan(1e-3)

    disposeAll(parts)
  })

  it('keeps pick boxes in world space after the origin rebase', () => {
    const parts = makeBatch()

    const pickBox = parts.batch.getWorldPickBoxes().get('A')
    expect(pickBox).toBeDefined()
    expect(Math.abs(pickBox!.min.x - (x0 - 0.5))).toBeLessThan(1e-3)
    expect(Math.abs(pickBox!.max.x - (x0 + dx + 0.5))).toBeLessThan(1e-3)
    expect(Math.abs(pickBox!.min.y - (y0 - 0.5))).toBeLessThan(1e-3)
    expect(Math.abs(pickBox!.max.y - (y0 + dy + 0.5))).toBeLessThan(1e-3)

    disposeAll(parts)
  })

  it('places highlight overlays at the glyph world position after rebase', () => {
    const parts = makeBatch()
    const { batch, fallback } = parts

    expect(batch.setHighlightByObjectId('A', 'hover', true)).toBe(true)
    fallback.updateMatrixWorld(true)
    const overlays: THREE.Mesh[] = []
    fallback.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (
        mesh.isMesh &&
        !(mesh as unknown as THREE.InstancedMesh).isInstancedMesh
      ) {
        overlays.push(mesh)
      }
    })
    expect(overlays).toHaveLength(2)
    expect(getHighlightUserData(overlays[0]).transientHighlight).toBe(true)
    expect(getHighlightUserData(overlays[0]).objectId).toBe('A')
    expect(Math.abs(overlays[0].matrixWorld.elements[12] - x0)).toBeLessThan(
      1e-3
    )
    expect(Math.abs(overlays[0].matrixWorld.elements[13] - y0)).toBeLessThan(
      1e-3
    )

    disposeAll(parts)
  })
})

describe('AcTrMeshGlyphWorldBatch compare / reading-mode tint', () => {
  const makeColoredBatch = (colorHex: number) => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial({ color: colorHex })
    const matrix = new Float32Array(new THREE.Matrix4().identity().elements)
    batch.enqueue([matrix], geometry, material, {
      objectId: 'text-yellow',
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
    return { batch, geometry, material, fallback, mesh: mesh! }
  }

  it('tints flushed mesh glyphs to the reading-mode base color', () => {
    const parts = makeColoredBatch(0xffff00)
    expect(parts.mesh).toBeDefined()
    expect(
      (parts.mesh.material as THREE.MeshBasicMaterial).color.getHex()
    ).toBe(0xffff00)

    parts.batch.setCompareDisplayColors({
      enabled: true,
      baseColor: 0x000000
    })
    expect(
      (parts.mesh.material as THREE.MeshBasicMaterial).color.getHex()
    ).toBe(0x000000)
    expect(parts.mesh.material).not.toBe(parts.material)

    parts.batch.setCompareDisplayColors({ enabled: false })
    expect(
      (parts.mesh.material as THREE.MeshBasicMaterial).color.getHex()
    ).toBe(0xffff00)
    // Flush owns a material clone so batch-highlight patches cannot touch the
    // style-cache instance; restore still returns the pre-compare tint.
    expect(parts.mesh.material).not.toBe(parts.material)

    parts.batch.dispose()
    parts.geometry.dispose()
    parts.material.dispose()
  })

  it('applies compare base tint to meshes flushed after setCompareDisplayColors', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    batch.setCompareDisplayColors({ enabled: true, baseColor: 0x000000 })

    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff })
    const matrix = new Float32Array(new THREE.Matrix4().identity().elements)
    batch.enqueue([matrix], geometry, material, {
      objectId: 'text-white',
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
    expect((mesh!.material as THREE.MeshBasicMaterial).color.getHex()).toBe(
      0x000000
    )

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })
})

describe('AcTrMeshGlyphWorldBatch re-enqueue', () => {
  it('prunes orphan InstancedMeshes when the same objectId enqueues again', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const first = new Float32Array(
      new THREE.Matrix4().makeTranslation(10, 0, 0).elements
    )
    const second = new Float32Array(
      new THREE.Matrix4().makeTranslation(20, 0, 0).elements
    )
    const fallback = new THREE.Group()

    batch.enqueue([first], geometry, material, {
      objectId: 'text-a',
      layerName: '0'
    })
    batch.flush(fallback)

    let meshes: THREE.InstancedMesh[] = []
    fallback.traverse(obj => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        meshes.push(obj as THREE.InstancedMesh)
      }
    })
    expect(meshes).toHaveLength(1)

    batch.removeByObjectId('text-a')
    batch.enqueue([second], geometry, material, {
      objectId: 'text-a',
      layerName: '0'
    })
    batch.flush(fallback)

    meshes = []
    fallback.traverse(obj => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        meshes.push(obj as THREE.InstancedMesh)
      }
    })
    // Prior mesh is disposed once no slots remain — asyncDraw rebuilds must
    // not stack dead InstancedMeshes every font wave.
    expect(meshes).toHaveLength(1)

    const visible = new THREE.Matrix4()
    meshes[0].getMatrixAt(0, visible)
    expect(visible.elements[12]).toBeCloseTo(0, 5)
    expect(meshes[0].position.x).toBeCloseTo(20, 5)

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })

  it('keeps each InstancedMesh instanceMatrix off the shared unit glyph', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    // Same BufferGeometry identity as a cached unit glyph reused across flushes.
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const fallback = new THREE.Group()
    const m0 = new Float32Array(
      new THREE.Matrix4().makeTranslation(1, 0, 0).elements
    )
    const m1 = new Float32Array(
      new THREE.Matrix4().makeTranslation(2, 0, 0).elements
    )

    batch.enqueue([m0], geometry, material, {
      objectId: 'a',
      layerName: '0'
    })
    batch.flush(fallback)

    batch.enqueue([m1], geometry, material, {
      objectId: 'b',
      layerName: '0'
    })
    batch.flush(fallback)

    const meshes: THREE.InstancedMesh[] = []
    fallback.traverse(obj => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        meshes.push(obj as THREE.InstancedMesh)
      }
    })
    expect(meshes).toHaveLength(2)

    // Unit glyph must not carry a live instanceMatrix — each InstancedMesh
    // owns an isolated geometry wrapper.
    expect(geometry.getAttribute('instanceMatrix')).toBeUndefined()
    expect(meshes[0].geometry).not.toBe(geometry)
    expect(meshes[1].geometry).not.toBe(geometry)
    expect(meshes[0].geometry).not.toBe(meshes[1].geometry)
    expect(meshes[0].instanceMatrix).not.toBe(meshes[1].instanceMatrix)
    // Vertex buffers stay shared with the cache.
    expect(meshes[0].geometry.getAttribute('position')).toBe(
      geometry.getAttribute('position')
    )
    expect(meshes[1].geometry.getAttribute('position')).toBe(
      geometry.getAttribute('position')
    )

    // three r152+ keeps instanceMatrix on the InstancedMesh (not geometry);
    // WebGLBindingStates bind object.instanceMatrix per object.id.
    expect(meshes[0].instanceMatrix).toBeDefined()
    expect(meshes[1].instanceMatrix).toBeDefined()

    const mat = new THREE.Matrix4()
    meshes[0].getMatrixAt(0, mat)
    expect(mat.elements[12]).toBeCloseTo(0, 5)
    expect(meshes[0].position.x).toBeCloseTo(1, 5)
    meshes[1].getMatrixAt(0, mat)
    expect(mat.elements[12]).toBeCloseTo(0, 5)
    expect(meshes[1].position.x).toBeCloseTo(2, 5)

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })
})

describe('AcTrMeshGlyphWorldBatch precise pick', () => {
  function createOrthoRaycaster(x: number, y: number): THREE.Raycaster {
    const raycaster = new THREE.Raycaster()
    const camera = new THREE.OrthographicCamera(-200, 200, 200, -200, 0.1, 1000)
    camera.position.set(x, y, 100)
    camera.lookAt(x, y, 0)
    camera.updateMatrixWorld(true)
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera)
    return raycaster
  }

  it('does not select a title-block INSERT via empty interior of glyph union AABB', () => {
    // Border glyphs at the four corners of a hollow 100×80 frame. The union
    // AABB covers the interior; precise pick must still miss there.
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const corners = [
      [0, 0],
      [100, 0],
      [100, 80],
      [0, 80]
    ] as const
    const matrices = corners.map(
      ([x, y]) =>
        new Float32Array(new THREE.Matrix4().makeTranslation(x, y, 0).elements)
    )
    batch.enqueue(matrices, geometry, material, {
      objectId: 'frame-insert',
      layerName: '0'
    })
    const fallback = new THREE.Group()
    batch.flush(fallback)

    expect(
      batch.intersectsObjectId('frame-insert', createOrthoRaycaster(50, 40))
    ).toBe(false)
    expect(
      batch.intersectsObjectId('frame-insert', createOrthoRaycaster(0, 0))
    ).toBe(true)
    expect(
      batch.intersectsObjectId('frame-insert', createOrthoRaycaster(100, 80))
    ).toBe(true)

    // Broad-phase union may still nominate the id for an interior query box.
    expect(
      batch.queryObjectIdsIntersectingBox({
        minX: 49,
        minY: 39,
        maxX: 51,
        maxY: 41
      })
    ).toContain('frame-insert')

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })

  it('does not hit glyphs of a hidden layer or a hidden entity', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const enqueue = (x: number, layerName: string) =>
      batch.enqueue(
        [
          new Float32Array(
            new THREE.Matrix4().makeTranslation(x, 0, 0).elements
          )
        ],
        geometry,
        material,
        { objectId: 'insert', layerName }
      )
    enqueue(0, 'GREEN')
    enqueue(50, 'RED')

    // A hidden layout group must not count: the scene keeps the model layout
    // hidden while a sheet shows it through a viewport.
    const layout = new THREE.Group()
    layout.visible = false
    const layers: Record<string, THREE.Group> = {
      GREEN: new THREE.Group(),
      RED: new THREE.Group()
    }
    layout.add(layers.GREEN, layers.RED)
    batch.flush(new THREE.Group(), layerName => layers[layerName])

    const pick = (x: number) => {
      const raycaster = createOrthoRaycaster(x, 0)
      return [
        batch.intersectsObjectId('insert', raycaster),
        batch.getObjectIdIntersectionDistance('insert', raycaster) !== undefined
      ]
    }
    expect([pick(0), pick(50)]).toEqual([
      [true, true],
      [true, true]
    ])

    layers.RED.visible = false
    expect([pick(0), pick(50)]).toEqual([
      [true, true],
      [false, false]
    ])

    layers.RED.visible = true
    expect(pick(50)).toEqual([true, true])

    batch.setVisibleByObjectId('insert', false)
    expect(pick(50)).toEqual([false, false])

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })
})

describe('AcTrMeshGlyphWorldBatch.removeBySourceId', () => {
  const translation = (x: number) =>
    new Float32Array(new THREE.Matrix4().makeTranslation(x, 0, 0).elements)

  function liveInstanceXs(root: THREE.Object3D): number[] {
    const xs: number[] = []
    const matrix = new THREE.Matrix4()
    const scale = new THREE.Vector3()
    root.traverse(obj => {
      const mesh = obj as THREE.InstancedMesh
      if (!mesh.isInstancedMesh) return
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix)
        scale.setFromMatrixScale(matrix)
        if (scale.x === 0) continue
        xs.push(matrix.elements[12] + mesh.position.x)
      }
    })
    return xs.sort((a, b) => a - b)
  }

  it('drops only the pending placements of one source under a shared id', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const meta = { objectId: 'TABLE', layerName: '0' }

    batch.enqueue([translation(0)], geometry, material, {
      ...meta,
      sourceId: 'cell-a'
    })
    batch.enqueue([translation(10)], geometry, material, {
      ...meta,
      sourceId: 'cell-b'
    })

    expect(batch.removeBySourceId('TABLE', 'cell-a')).toBe(true)
    expect(batch.placementCount).toBe(1)

    const root = new THREE.Group()
    batch.flush(root)
    expect(liveInstanceXs(root)).toEqual([10])

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })

  it('replaces one source of a flushed shared id and keeps its siblings', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const meta = { objectId: 'INSERT', layerName: '0' }
    const root = new THREE.Group()

    batch.enqueue([translation(0)], geometry, material, {
      ...meta,
      sourceId: 'text-a'
    })
    batch.enqueue([translation(10)], geometry, material, {
      ...meta,
      sourceId: 'text-b'
    })
    batch.flush(root)
    expect(liveInstanceXs(root)).toEqual([0, 10])

    expect(batch.removeBySourceId('INSERT', 'text-b')).toBe(true)
    batch.enqueue([translation(30)], geometry, material, {
      ...meta,
      sourceId: 'text-b'
    })
    batch.flush(root)

    expect(liveInstanceXs(root)).toEqual([0, 30])
    const pickBox = batch.getWorldPickBoxes().get('INSERT')
    expect(pickBox?.min.x).toBeCloseTo(-0.5, 5)
    expect(pickBox?.max.x).toBeCloseTo(30.5, 5)

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })
})

describe('AcTrMeshGlyphWorldBatch highlight after source rebuild', () => {
  it('re-highlights a rebuilt source of a selected shared id', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial()
    const meta = { objectId: 'TABLE', layerName: '0' }
    const root = new THREE.Group()
    const at = (x: number) =>
      new Float32Array(new THREE.Matrix4().makeTranslation(x, 0, 0).elements)
    const countOverlays = () => {
      let count = 0
      root.traverse(obj => {
        if (getHighlightUserData(obj).transientHighlight) count++
      })
      return count
    }

    batch.enqueue([at(0)], geometry, material, { ...meta, sourceId: 'a' })
    batch.enqueue([at(10)], geometry, material, { ...meta, sourceId: 'b' })
    batch.flush(root)
    batch.setHighlightByObjectId('TABLE', 'select', true)
    const before = countOverlays()
    expect(before).toBeGreaterThan(0)

    batch.removeBySourceId('TABLE', 'b')
    batch.enqueue([at(30)], geometry, material, { ...meta, sourceId: 'b' })
    batch.flush(root)

    expect(countOverlays()).toBe(before)

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })
})

describe('AcTrMeshGlyphWorldBatch.repaintForegroundMaterials', () => {
  it('repaints owned ACI-7 material clones after a canvas background change', () => {
    const batch = new AcTrMeshGlyphWorldBatch()
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff })
    setMaterialMetadata(material, {
      layer: 'Text',
      materialKey: 'fg',
      isForeground: true,
      isByLayerColor: true,
      isByLayerLineType: false,
      isByLayerLineWeight: false,
      isByLayerTransparency: false
    })
    const matrix = new Float32Array(new THREE.Matrix4().identity().elements)
    const parent = new THREE.Group()

    batch.enqueue([matrix], geometry, material, {
      objectId: 'C4',
      layerName: 'Text'
    })
    batch.flush(parent)
    batch.repaintForegroundMaterials(0x000000)

    let painted: THREE.Material | undefined
    parent.traverse(obj => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        painted = (obj as THREE.InstancedMesh).material as THREE.Material
      }
    })
    expect(painted).toBeDefined()
    expect((painted as THREE.MeshBasicMaterial).color.getHex()).toBe(0x000000)

    batch.dispose()
    geometry.dispose()
    material.dispose()
  })
})
