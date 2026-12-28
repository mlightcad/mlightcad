import {
  AcCmColor,
  AcDbDatabase,
  AcDbVisualStyle,
  AcGiRenderMode,
  AcGiVisualStyleType
} from '@mlightcad/data-model'
import * as THREE from 'three'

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
})
