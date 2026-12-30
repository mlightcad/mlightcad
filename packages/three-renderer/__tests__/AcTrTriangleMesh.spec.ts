import {
  AcCmColor,
  AcCmTransparency,
  AcDbDatabase,
  AcDbVisualStyle,
  AcGiRenderMode,
  AcGiVisualStyleType
} from '@mlightcad/data-model'
import * as THREE from 'three'

import { AcTrBatchedGroup } from '../src/batch/AcTrBatchedGroup'
import { AcTrBatchedMesh } from '../src/batch/AcTrBatchedMesh'
import { AcTrTriangleMesh } from '../src/object/AcTrTriangleMesh'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import {
  actrCreateLitMeshMaterial,
  actrGetLitMeshLighting,
  actrGrayscaleVertexColors
} from '../src/style/AcTrMeshLighting'
import { AcTrSubEntityTraitsUtil } from '../src/util'
import { AcTrMaterialUtil } from '../src/util/AcTrMaterialUtil'
import { getSceneDrawableUserData } from '../src/util/AcTrObjectUserData'

const shadedContext = (
  type: AcGiVisualStyleType,
  name: string,
  renderMode: AcGiRenderMode
) => {
  const db = new AcDbDatabase()
  db.createDefaultData()
  const style = new AcDbVisualStyle()
  style.description = name
  style.type = type
  db.objects.visualStyle.setAt(name, style)
  const vport = db.ensureActiveVport()
  vport.visualStyleObjectId = style.objectId
  vport.renderMode = renderMode
  const context = new AcTrRenderContext()
  context.database = db
  return context
}

describe('AcTrTriangleMesh', () => {
  it('rebases double-precision world positions before creating GPU geometry', () => {
    const origin = 1_000_000_000
    const entity = new AcTrTriangleMesh(
      new Float64Array([
        origin,
        2_000_000_000,
        3_000_000_000,
        origin + 10,
        2_000_000_000,
        3_000_000_000,
        origin,
        2_000_000_010,
        3_000_000_005
      ]),
      new Uint32Array([0, 1, 2]),
      AcTrSubEntityTraitsUtil.createDefaultTraits(),
      new AcTrRenderContext()
    )

    expect(entity.children).toHaveLength(1)
    const mesh = entity.children[0] as THREE.Mesh
    const positions = mesh.geometry.getAttribute('position')

    expect(mesh.position.x).toBeCloseTo(origin + 5)
    expect(mesh.position.y).toBeCloseTo(2_000_000_005)
    expect(mesh.position.z).toBeCloseTo(3_000_000_002.5)
    expect(
      Math.max(...Array.from(positions.array as Float32Array).map(Math.abs))
    ).toBeLessThanOrEqual(5)
    expect(entity.wcsBbox.min.x).toBeCloseTo(origin)
    expect(entity.wcsBbox.max.y).toBeCloseTo(2_000_000_010)
    expect(positions.count).toBe(3)
    expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial)
    expect((mesh.material as THREE.MeshBasicMaterial).side).toBe(
      THREE.DoubleSide
    )
    expect(getSceneDrawableUserData(mesh).styleMaterialId).toEqual(
      expect.any(Number)
    )
    expect(entity.resolveDrawMode()).toBe('unbatch')
  })

  it('rejects triangle indices outside the position buffer', () => {
    expect(
      () =>
        new AcTrTriangleMesh(
          new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          new Uint32Array([0, 1, 3]),
          AcTrSubEntityTraitsUtil.createDefaultTraits(),
          new AcTrRenderContext()
        )
    ).toThrow(RangeError)
  })

  it('uses Phong lighting and vertex normals for Realistic meshes', () => {
    const entity = new AcTrTriangleMesh(
      new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      new Uint32Array([0, 1, 2]),
      AcTrSubEntityTraitsUtil.createDefaultTraits(),
      shadedContext(
        AcGiVisualStyleType.Realistic,
        'Realistic',
        AcGiRenderMode.GOURAUD_SHADED
      )
    )
    const mesh = entity.children[0] as THREE.Mesh
    expect(mesh.material).toBeInstanceOf(THREE.MeshPhongMaterial)
    expect(actrGetLitMeshLighting(mesh.material as THREE.Material)).toBe(
      'phong'
    )
    expect(mesh.geometry.getAttribute('normal')).toBeDefined()
    expect((mesh.material as THREE.MeshPhongMaterial).side).toBe(
      THREE.DoubleSide
    )
  })

  it('uses a Gooch shader for Conceptual meshes', () => {
    const entity = new AcTrTriangleMesh(
      new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      new Uint32Array([0, 1, 2]),
      AcTrSubEntityTraitsUtil.createDefaultTraits(),
      shadedContext(
        AcGiVisualStyleType.Conceptual,
        'Conceptual',
        AcGiRenderMode.GOURAUD_SHADED
      )
    )
    const mesh = entity.children[0] as THREE.Mesh
    expect(mesh.material).toBeInstanceOf(THREE.ShaderMaterial)
    expect(actrGetLitMeshLighting(mesh.material as THREE.Material)).toBe(
      'gooch'
    )
    const gooch = mesh.material as THREE.ShaderMaterial
    expect(gooch.clipping).toBe(true)
    expect(gooch.fragmentShader).toContain('colorspace_fragment')
    expect(gooch.vertexShader).toContain('clipping_planes_vertex')
  })

  it('converts Shades of Gray mesh colours to grayscale', () => {
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    const red = new AcCmColor()
    red.setRGB(255, 0, 0)
    traits.color = red
    const entity = new AcTrTriangleMesh(
      new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      new Uint32Array([0, 1, 2]),
      traits,
      shadedContext(
        AcGiVisualStyleType.ShadesOfGray,
        'Shades of Gray',
        AcGiRenderMode.GOURAUD_SHADED
      )
    )
    const mesh = entity.children[0] as THREE.Mesh
    expect(actrGetLitMeshLighting(mesh.material as THREE.Material)).toBe('gray')
    const colors = mesh.geometry.getAttribute('color')
    expect(colors).toBeDefined()
    // Rec. 709 gray of pure red is 54/255; fill materials keep a white tint.
    const gray = new THREE.Color(0x363636)
    for (const i of [0, colors.count - 1]) {
      expect(colors.getX(i)).toBeCloseTo(gray.r, 6)
      expect(colors.getY(i)).toBeCloseTo(gray.g, 6)
      expect(colors.getZ(i)).toBeCloseTo(gray.b, 6)
    }

    // A layer refresh runs it again on colours that are gray already.
    actrGrayscaleVertexColors(mesh.geometry)
    expect(colors.getX(0)).toBeCloseTo(gray.r, 6)
  })

  it('gives a selected Conceptual mesh the plain highlight color', () => {
    const material = actrCreateLitMeshMaterial(
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      { lighting: 'gooch', specular: false },
      { vertexColors: true }
    ) as THREE.ShaderMaterial
    AcTrMaterialUtil.setMaterialColor(material, new THREE.Color(0x08e8de))
    expect(material.uniforms.u_color.value.getHex()).toBe(0x08e8de)
    expect(material.vertexColors).toBe(false)
  })

  it('rejects non-finite positions', () => {
    expect(
      () =>
        new AcTrTriangleMesh(
          new Float64Array([0, 0, 0, 1, 0, Number.NaN, 0, 1, 0]),
          new Uint32Array([0, 1, 2]),
          AcTrSubEntityTraitsUtil.createDefaultTraits(),
          new AcTrRenderContext()
        )
    ).toThrow(RangeError)
  })

  it('batches opaque 3D meshes while preserving world depth and normals', () => {
    const context = shadedContext(
      AcGiVisualStyleType.Realistic,
      'Realistic',
      AcGiRenderMode.GOURAUD_SHADED
    )
    const group = new AcTrBatchedGroup()
    const entities: AcTrTriangleMesh[] = []

    for (let index = 0; index < 24; index++) {
      const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
      const color = new AcCmColor()
      color.setRGB(index * 9, 255 - index * 7, index * 5)
      traits.color = color

      const entity = new AcTrTriangleMesh(
        new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        new Uint32Array([0, 1, 2]),
        traits,
        context
      )
      entity.objectId = `mesh-${index}`
      entity.layerName = '0'
      entity.position.z = index * 2
      if (index === 1) entity.rotation.x = Math.PI / 2
      if (index === 2) entity.scale.x = -1
      entities.push(entity)
      group.addEntity(entity)
    }

    expect(
      group.stats.mesh.indexed.count + group.stats.mesh.nonIndexed.count
    ).toBe(1)
    expect(group.stats.unbatched.byType.mesh).toBe(0)

    const batch = group.children.find(
      (child): child is AcTrBatchedMesh => child instanceof AcTrBatchedMesh
    )
    expect(batch).toBeDefined()
    if (!batch) {
      throw new Error('Expected one depth-preserving mesh batch')
    }

    const position = batch.geometry.getAttribute('position')
    if (!position) {
      throw new Error('Expected the depth-preserving batch to retain positions')
    }
    const normal = batch.geometry.getAttribute('normal')
    if (!normal) {
      throw new Error('Expected the depth-preserving batch to retain normals')
    }
    const firstRange = batch.getGeometryRangeAt(0)
    const rotatedRange = batch.getGeometryRangeAt(1)
    const mirroredRange = batch.getGeometryRangeAt(2)

    const rotatedNormal = new THREE.Vector3().fromBufferAttribute(
      normal,
      rotatedRange.vertexStart
    )
    expect(rotatedNormal.x).toBeCloseTo(0, 4)
    expect(rotatedNormal.y).toBeCloseTo(-1, 4)
    expect(rotatedNormal.z).toBeCloseTo(0, 4)

    const mirroredNormal = new THREE.Vector3().fromBufferAttribute(
      normal,
      mirroredRange.vertexStart
    )
    expect(mirroredNormal.z).toBeCloseTo(-1, 4)

    batch.updateMatrixWorld(true)
    const packedWorldPoint = new THREE.Vector3()
      .fromBufferAttribute(position, firstRange.vertexStart)
      .applyMatrix4(batch.matrixWorld)
    const sourceFirstMesh = entities[0]!.children[0] as THREE.Mesh
    sourceFirstMesh.updateWorldMatrix(true, false)
    const sourceFirstWorldPoint = new THREE.Vector3()
      .fromBufferAttribute(sourceFirstMesh.geometry.getAttribute('position'), 0)
      .applyMatrix4(sourceFirstMesh.matrixWorld)
    const sourceFarMesh = entities[12]!.children[0] as THREE.Mesh
    sourceFarMesh.updateWorldMatrix(true, false)
    const sourceFarWorldPoint = new THREE.Vector3()
      .fromBufferAttribute(sourceFarMesh.geometry.getAttribute('position'), 0)
      .applyMatrix4(sourceFarMesh.matrixWorld)
    const packedFarPoint = new THREE.Vector3()
      .fromBufferAttribute(position, batch.getGeometryRangeAt(12).vertexStart)
      .applyMatrix4(batch.matrixWorld)
    expect(packedWorldPoint.distanceTo(sourceFirstWorldPoint)).toBeLessThan(
      0.001
    )
    expect(packedFarPoint.distanceTo(sourceFarWorldPoint)).toBeLessThan(0.001)
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(0.25, 0.25, 100),
      new THREE.Vector3(0, 0, -1)
    )
    expect(group.isIntersectWith('mesh-0', raycaster)).toBe(true)
    expect(group.isIntersectWith('mesh-12', raycaster)).toBe(true)

    entities.forEach(entity => entity.dispose())
    group.clear()
  })

  it('keeps transparent 3D meshes on the existing per-object path', () => {
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.transparency = new AcCmTransparency(128)
    const entity = new AcTrTriangleMesh(
      new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      new Uint32Array([0, 1, 2]),
      traits,
      new AcTrRenderContext()
    )
    entity.objectId = 'transparent-mesh'
    entity.layerName = '0'
    const group = new AcTrBatchedGroup()

    group.addEntity(entity)

    expect(
      group.stats.mesh.indexed.count + group.stats.mesh.nonIndexed.count
    ).toBe(0)
    expect(group.stats.unbatched.byType.mesh).toBe(1)

    entity.dispose()
    group.clear()
  })

  it('updates ByLayer mesh colours in the packed vertex buffer', () => {
    const context = shadedContext(
      AcGiVisualStyleType.Realistic,
      'Realistic',
      AcGiRenderMode.GOURAUD_SHADED
    )
    const entity = new AcTrTriangleMesh(
      new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      new Uint32Array([0, 1, 2]),
      AcTrSubEntityTraitsUtil.createDefaultTraits(),
      context
    )
    entity.objectId = 'by-layer-mesh'
    entity.layerName = '0'
    const group = new AcTrBatchedGroup()
    group.addEntity(entity)

    const batch = group.children.find(
      (child): child is AcTrBatchedMesh => child instanceof AcTrBatchedMesh
    )
    if (!batch) {
      throw new Error('Expected the depth-preserving mesh batch')
    }
    const range = batch.getGeometryRangeAt(0)
    const layerColor = new AcCmColor()
    layerColor.setRGB(51, 153, 204)

    group.rebindMaterialsForLayer('0', { color: layerColor }, () => undefined)

    const color = batch.geometry.getAttribute('color')
    if (!color) {
      throw new Error('Expected the depth-preserving batch to retain colors')
    }
    const expectedColor = new THREE.Color(layerColor.RGB ?? 0)
    expect(color.getX(range.vertexStart)).toBeCloseTo(expectedColor.r, 4)
    expect(color.getY(range.vertexStart)).toBeCloseTo(expectedColor.g, 4)
    expect(color.getZ(range.vertexStart)).toBeCloseTo(expectedColor.b, 4)

    entity.dispose()
    group.clear()
  })

  it('keeps ByLayer mesh batches isolated by layer during color updates', () => {
    const context = shadedContext(
      AcGiVisualStyleType.Realistic,
      'Realistic',
      AcGiRenderMode.GOURAUD_SHADED
    )
    const group = new AcTrBatchedGroup()
    const entities: AcTrTriangleMesh[] = []

    for (const layerName of ['A', 'B']) {
      const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
      traits.layer = layerName
      const entity = new AcTrTriangleMesh(
        new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        new Uint32Array([0, 1, 2]),
        traits,
        context
      )
      entity.objectId = `by-layer-${layerName}`
      entity.layerName = layerName
      entities.push(entity)
      group.addEntity(entity)
    }

    const batches = group.children.filter(
      (child): child is AcTrBatchedMesh => child instanceof AcTrBatchedMesh
    )
    expect(batches).toHaveLength(2)
    const batchA = batches.find(
      batch =>
        !Array.isArray(batch.material) && batch.material.userData.layer === 'A'
    )
    const batchB = batches.find(
      batch =>
        !Array.isArray(batch.material) && batch.material.userData.layer === 'B'
    )
    if (!batchA || !batchB) {
      throw new Error('Expected separate depth batches for layers A and B')
    }

    const colorB = batchB.geometry.getAttribute('color')
    if (!colorB) {
      throw new Error('Expected the depth-preserving batch to retain colors')
    }
    const rangeB = batchB.getGeometryRangeAt(0)
    const originalB = [
      colorB.getX(rangeB.vertexStart),
      colorB.getY(rangeB.vertexStart),
      colorB.getZ(rangeB.vertexStart)
    ]

    const layerColorA = new AcCmColor()
    layerColorA.setRGB(51, 153, 204)
    group.rebindMaterialsForLayer('A', { color: layerColorA }, () => undefined)

    const colorA = batchA.geometry.getAttribute('color')
    if (!colorA) {
      throw new Error('Expected the depth-preserving batch to retain colors')
    }
    const rangeA = batchA.getGeometryRangeAt(0)
    const expectedA = new THREE.Color(layerColorA.RGB ?? 0)
    expect(colorA.getX(rangeA.vertexStart)).toBeCloseTo(expectedA.r, 4)
    expect(colorA.getY(rangeA.vertexStart)).toBeCloseTo(expectedA.g, 4)
    expect(colorA.getZ(rangeA.vertexStart)).toBeCloseTo(expectedA.b, 4)
    expect(colorB.getX(rangeB.vertexStart)).toBe(originalB[0])
    expect(colorB.getY(rangeB.vertexStart)).toBe(originalB[1])
    expect(colorB.getZ(rangeB.vertexStart)).toBe(originalB[2])

    entities.forEach(entity => entity.dispose())
    group.clear()
  })
})
