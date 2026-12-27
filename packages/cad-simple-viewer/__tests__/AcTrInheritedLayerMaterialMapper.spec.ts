import { AcGiSubEntityTraits } from '@mlightcad/data-model'
import {
  actrGetVertexColorBinding,
  AcTrRenderer,
  getMaterialMetadata,
  setMaterialMetadata
} from '@mlightcad/three-renderer'
import * as THREE from 'three'

import { AcTrInheritedLayerMaterialMapper } from '../src/view/AcTrInheritedLayerMaterialMapper'

describe('AcTrInheritedLayerMaterialMapper', () => {
  it('remaps layer-0 ByLayer materials to the INSERT layer', () => {
    const sourceMaterial = new THREE.LineBasicMaterial({ color: 0xffffff })
    setMaterialMetadata(sourceMaterial, {
      layer: '0',
      materialKey: 'layer0',
      isByLayerColor: true,
      isByLayerLineType: false,
      isByLayerLineWeight: false,
      isByLayerTransparency: false,
      isForeground: false
    })

    const reboundMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 })
    setMaterialMetadata(reboundMaterial, {
      layer: 'INSERT',
      materialKey: 'insert',
      isByLayerColor: true,
      isByLayerLineType: false,
      isByLayerLineWeight: false,
      isByLayerTransparency: false,
      isForeground: false
    })

    const getLayerBoundMaterial = jest.fn(() => reboundMaterial)
    const renderer = {
      getLayerBoundMaterial
    } as unknown as AcTrRenderer

    const mapper = new AcTrInheritedLayerMaterialMapper(
      () =>
        ({
          layer: 'INSERT'
        }) as Partial<AcGiSubEntityTraits>,
      renderer
    )

    const mesh = new THREE.Line(new THREE.BufferGeometry(), sourceMaterial)
    mesh.userData.layerName = '0'

    mapper.remap([mesh], '0', 'INSERT')

    expect(mesh.userData.layerName).toBe('INSERT')
    expect(mesh.material).toBe(reboundMaterial)
    expect(mesh.userData.styleMaterialId).toBe(reboundMaterial.id)
    expect(getLayerBoundMaterial).toHaveBeenCalled()
  })

  it('rewrites vertex colours when remapping a VC ByLayer material to INSERT', () => {
    const sourceMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      vertexColors: true
    })
    setMaterialMetadata(sourceMaterial, {
      layer: '0',
      materialKey: 'vc_layer0',
      isByLayerColor: true,
      usesVertexColors: true,
      isForeground: false
    })

    const reboundMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      vertexColors: true
    })
    setMaterialMetadata(reboundMaterial, {
      layer: 'INSERT',
      materialKey: 'vc_insert',
      isByLayerColor: true,
      usesVertexColors: true,
      isForeground: false
    })

    const getLayerBoundMaterial = jest.fn(() => reboundMaterial)
    const renderer = {
      getLayerBoundMaterial,
      styleManager: { currentBackgroundColor: 0x000000 }
    } as unknown as AcTrRenderer

    const mapper = new AcTrInheritedLayerMaterialMapper(
      () =>
        ({
          layer: 'INSERT',
          color: { isForeground: false, RGB: 0xffff00 }
        }) as Partial<AcGiSubEntityTraits>,
      renderer
    )

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3)
    )
    const mesh = new THREE.Line(geometry, sourceMaterial)
    mesh.userData.layerName = '0'

    mapper.remap([mesh], '0', 'INSERT')

    expect(mesh.material).toBe(reboundMaterial)
    const color = geometry.getAttribute('color') as THREE.BufferAttribute
    expect(color).toBeDefined()
    expect(color.getX(0)).toBeCloseTo(1)
    expect(color.getY(0)).toBeCloseTo(1)
    expect(color.getZ(0)).toBeCloseTo(0)
    expect(actrGetVertexColorBinding(geometry)).toEqual({
      isByLayerColor: true,
      isForeground: false
    })
  })

  it('binds ByLayer materials, single or in an array, to the inner INSERT', () => {
    const materialOn = (layer: string, isByLayerColor: boolean) => {
      const material = new THREE.LineBasicMaterial()
      setMaterialMetadata(material, {
        layer,
        materialKey: layer,
        isByLayerColor,
        hasColorProvenance: true
      })
      return material
    }
    const mapper = new AcTrInheritedLayerMaterialMapper(layer => ({ layer }), {
      getLayerBoundMaterial: (_material: THREE.Material, layer: string) =>
        materialOn(layer, true)
    } as unknown as AcTrRenderer)
    const explicit = materialOn('0', false)
    const nestedLine = <T extends THREE.Material | THREE.Material[]>(
      material: T
    ) => {
      const line = new THREE.LineSegments(new THREE.BufferGeometry(), material)
      line.userData.authoredLayerName = '0'
      line.userData.layerName = 'INNER'
      mapper.remap([line], '0', 'OUTER')
      return line.material
    }

    const single = nestedLine<THREE.Material>(materialOn('0', true))
    expect(getMaterialMetadata(single).layer).toBe('INNER')
    const array = nestedLine([materialOn('0', true), explicit])
    expect(getMaterialMetadata(array[0]).layer).toBe('INNER')
    expect(array[1]).toBe(explicit)
  })

  it('keeps the class of the template geometry in the copy', () => {
    const material = new THREE.LineBasicMaterial({ vertexColors: true })
    setMaterialMetadata(material, {
      isByLayerColor: true,
      usesVertexColors: true
    })
    const mapper = new AcTrInheritedLayerMaterialMapper(
      () =>
        ({
          color: { isForeground: false, RGB: 0xff0000 }
        }) as Partial<AcGiSubEntityTraits>,
      { getLayerBoundMaterial: () => material } as unknown as AcTrRenderer
    )
    const template = new THREE.InstancedBufferGeometry()
    template.instanceCount = 3
    template.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3)
    )
    const line = new THREE.LineSegments(template, material)
    line.userData.layerName = '0'
    line.userData.sharesTemplateGeometry = true

    mapper.remap([line], '0', 'RED')

    const copy = line.geometry as THREE.InstancedBufferGeometry
    expect(copy).not.toBe(template)
    expect(copy).toBeInstanceOf(THREE.InstancedBufferGeometry)
    expect(copy.instanceCount).toBe(3)
  })

  it('recolours a copy of shared template geometry, one per layer', () => {
    const material = new THREE.LineBasicMaterial({ vertexColors: true })
    setMaterialMetadata(material, {
      layer: '0',
      materialKey: 'vc_layer0',
      isByLayerColor: true,
      usesVertexColors: true
    })
    const layerColors: Record<string, number> = {
      '0': 0xffffff,
      RED: 0xff0000,
      BLUE: 0x0000ff
    }
    const mapper = new AcTrInheritedLayerMaterialMapper(
      layer =>
        ({
          layer,
          color: { isForeground: false, RGB: layerColors[layer] }
        }) as Partial<AcGiSubEntityTraits>,
      {
        getLayerBoundMaterial: () => material,
        styleManager: { currentBackgroundColor: 0x000000 }
      } as unknown as AcTrRenderer
    )

    const template = new THREE.BufferGeometry()
    template.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3)
    )
    template.setAttribute(
      'color',
      new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1], 3)
    )
    template.setIndex([0, 1])
    template.addGroup(0, 2, 0)
    template.userData.tag = 'template'
    const insertOn = (layer: string) => {
      const line = new THREE.LineSegments(template, material)
      line.userData.layerName = '0'
      line.userData.sharesTemplateGeometry = true
      mapper.remap([line], '0', layer)
      return line.geometry
    }

    const red = insertOn('RED')
    const blue = insertOn('BLUE')

    // One geometry per layer keeps INSERTs of a layer in one instanced batch.
    expect(insertOn('RED')).toBe(red)
    expect(blue).not.toBe(red)
    expect(insertOn('0')).toBe(template)
    expect([...red.getAttribute('color').array]).toEqual([1, 0, 0, 1, 0, 0])
    expect([...blue.getAttribute('color').array]).toEqual([0, 0, 1, 0, 0, 1])
    expect([...template.getAttribute('color').array]).toEqual([
      1, 1, 1, 1, 1, 1
    ])
    expect(red.getAttribute('position')).toBe(template.getAttribute('position'))
    expect(red.index).toBe(template.index)
    expect(red.groups).toEqual(template.groups)
    expect(red.userData.tag).toBe('template')
    expect(actrGetVertexColorBinding(template)).toBeUndefined()

    const disposed = jest.fn()
    red.addEventListener('dispose', disposed)
    template.dispose()
    expect(disposed).toHaveBeenCalledTimes(1)
  })

  it('skips explicit foreground materials on layer 0', () => {
    const sourceMaterial = new THREE.LineBasicMaterial({ color: 0xffffff })
    setMaterialMetadata(sourceMaterial, {
      layer: '0',
      materialKey: 'fg',
      isByLayerColor: false,
      isByLayerLineType: false,
      isByLayerLineWeight: false,
      isByLayerTransparency: false,
      isForeground: true
    })

    const getLayerBoundMaterial = jest.fn()
    const renderer = {
      getLayerBoundMaterial
    } as unknown as AcTrRenderer

    const mapper = new AcTrInheritedLayerMaterialMapper(
      () => ({ layer: 'INSERT' }),
      renderer
    )

    const mesh = new THREE.Line(new THREE.BufferGeometry(), sourceMaterial)
    mesh.userData.layerName = '0'

    mapper.remap([mesh], '0', 'INSERT')

    expect(mesh.userData.layerName).toBe('INSERT')
    expect(mesh.material).toBe(sourceMaterial)
    expect(getLayerBoundMaterial).not.toHaveBeenCalled()
  })

  it('repairs layer-0 foreground materials whose colour binding was lost', () => {
    // Legacy conversion paths can drop `isByLayerColor` entirely while other
    // ByLayer markers survive. Such a material is still layer-bound, so it must
    // inherit the INSERT layer (and the repair promotes it for future updates).
    const sourceMaterial = new THREE.LineBasicMaterial({ color: 0xffffff })
    setMaterialMetadata(sourceMaterial, {
      layer: '0',
      materialKey: 'layer0-lw',
      isByLayerLineType: false,
      isByLayerLineWeight: true,
      isByLayerTransparency: false,
      isForeground: true
    })

    const reboundMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 })
    const getLayerBoundMaterial = jest.fn(() => reboundMaterial)
    const renderer = {
      getLayerBoundMaterial
    } as unknown as AcTrRenderer

    const mapper = new AcTrInheritedLayerMaterialMapper(
      () => ({ layer: 'INSERT' }),
      renderer
    )

    const mesh = new THREE.Line(new THREE.BufferGeometry(), sourceMaterial)
    mesh.userData.layerName = '0'

    mapper.remap([mesh], '0', 'INSERT')

    expect(mesh.material).toBe(reboundMaterial)
    expect(getMaterialMetadata(sourceMaterial).isByLayerColor).toBe(true)
    expect(getLayerBoundMaterial).toHaveBeenCalled()
  })

  it('keeps an explicit ACI-7 colour on layer 0 inside a coloured INSERT', () => {
    // Regression (ASD96 title frame): an explicit ACI-7 polyline with ByLayer
    // lineweight was promoted to ByLayer colour and rendered in the INSERT
    // layer's red. With truthful `isByLayerColor` metadata it must stay white.
    const sourceMaterial = new THREE.LineBasicMaterial({ color: 0xffffff })
    setMaterialMetadata(sourceMaterial, {
      layer: '0',
      materialKey: 'layer0-explicit-aci7',
      isByLayerColor: false,
      isByLayerLineType: false,
      isByLayerLineWeight: true,
      isByLayerTransparency: false,
      isForeground: true,
      // Provenance is what makes `isByLayerColor: false` authoritative.
      hasColorProvenance: true
    })

    const getLayerBoundMaterial = jest.fn(
      (material: THREE.Material) => material
    )
    const renderer = {
      getLayerBoundMaterial
    } as unknown as AcTrRenderer

    const mapper = new AcTrInheritedLayerMaterialMapper(
      () =>
        ({
          layer: 'INSERT',
          color: { isForeground: false, RGB: 0xff0000 }
        }) as Partial<AcGiSubEntityTraits>,
      renderer
    )

    const mesh = new THREE.Line(new THREE.BufferGeometry(), sourceMaterial)
    mesh.userData.layerName = '0'

    mapper.remap([mesh], '0', 'INSERT')

    // The colour is explicitly ACI-7, so the material must not be promoted to
    // ByLayer and must not be rebound to the red INSERT layer material.
    expect(getMaterialMetadata(sourceMaterial).isByLayerColor).toBe(false)
    expect(getLayerBoundMaterial).not.toHaveBeenCalled()
    expect(mesh.material).toBe(sourceMaterial)
    expect((sourceMaterial as THREE.LineBasicMaterial).color.getHex()).toBe(
      0xffffff
    )
  })

  it('does not promote absolute non-foreground colour when only lineweight is ByLayer', () => {
    // Regression: legend header hatch (ACI 251 gray on layer 0) was promoted to
    // ByLayer colour and inherited the INSERT layer's ACI 7 → solid white header.
    const sourceMaterial = new THREE.MeshBasicMaterial({ color: 0x5b5b5b })
    setMaterialMetadata(sourceMaterial, {
      layer: '0',
      materialKey: 'legend-header',
      isByLayerColor: false,
      isByLayerLineType: false,
      isByLayerLineWeight: true,
      isByLayerTransparency: false,
      isForeground: false
    })

    const getLayerBoundMaterial = jest.fn(
      (material: THREE.Material) => material
    )
    const renderer = {
      getLayerBoundMaterial
    } as unknown as AcTrRenderer

    const mapper = new AcTrInheritedLayerMaterialMapper(
      () =>
        ({
          layer: 'INSERT',
          color: { isForeground: true, RGB: 0xffffff }
        }) as Partial<AcGiSubEntityTraits>,
      renderer
    )

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sourceMaterial)
    mesh.userData.layerName = '0'

    mapper.remap([mesh], '0', 'INSERT')

    expect(getMaterialMetadata(sourceMaterial).isByLayerColor).toBe(false)
    expect(getLayerBoundMaterial).toHaveBeenCalled()
    const promoted = getLayerBoundMaterial.mock.calls[0][0] as THREE.Material
    expect(getMaterialMetadata(promoted).isByLayerColor).toBe(false)
  })

  it('sets styleMaterialId when remapping array materials', () => {
    const sourceMaterial = new THREE.LineBasicMaterial({ color: 0xffffff })
    setMaterialMetadata(sourceMaterial, {
      layer: '0',
      materialKey: 'layer0',
      isByLayerColor: true,
      isByLayerLineType: false,
      isByLayerLineWeight: false,
      isByLayerTransparency: false,
      isForeground: false
    })

    const reboundMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 })
    const renderer = {
      getLayerBoundMaterial: jest.fn(() => reboundMaterial)
    } as unknown as AcTrRenderer

    const mapper = new AcTrInheritedLayerMaterialMapper(
      () => ({ layer: 'INSERT' }),
      renderer
    )

    const mesh = new THREE.Line(new THREE.BufferGeometry(), [
      sourceMaterial,
      sourceMaterial
    ])
    mesh.userData.layerName = '0'

    mapper.remap([mesh], '0', 'INSERT')

    expect(mesh.userData.styleMaterialId).toBe(reboundMaterial.id)
  })

  it('clears styleMaterialId when array materials remap to different ids', () => {
    const sourceMaterialA = new THREE.LineBasicMaterial({ color: 0xffffff })
    const sourceMaterialB = new THREE.LineBasicMaterial({ color: 0x00ff00 })
    setMaterialMetadata(sourceMaterialA, {
      layer: '0',
      materialKey: 'layer0-a',
      isByLayerColor: true,
      isForeground: false
    })
    setMaterialMetadata(sourceMaterialB, {
      layer: '0',
      materialKey: 'layer0-b',
      isByLayerColor: true,
      isForeground: false
    })

    const reboundMaterialA = new THREE.LineBasicMaterial({ color: 0xff0000 })
    const reboundMaterialB = new THREE.LineBasicMaterial({ color: 0x0000ff })
    const renderer = {
      getLayerBoundMaterial: jest.fn((material: THREE.Material) =>
        material === sourceMaterialA ? reboundMaterialA : reboundMaterialB
      )
    } as unknown as AcTrRenderer

    const mapper = new AcTrInheritedLayerMaterialMapper(
      () => ({ layer: 'INSERT' }),
      renderer
    )

    const mesh = new THREE.Line(new THREE.BufferGeometry(), [
      sourceMaterialA,
      sourceMaterialB
    ])
    mesh.userData.layerName = '0'
    mesh.userData.styleMaterialId = sourceMaterialA.id

    mapper.remap([mesh], '0', 'INSERT')

    expect(mesh.userData.styleMaterialId).toBeUndefined()
    expect(mesh.material).toEqual([reboundMaterialA, reboundMaterialB])
  })
})
