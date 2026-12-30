import { AcCmColor, AcGiSubEntityTraits } from '@mlightcad/data-model'
import * as THREE from 'three'

import { AcTrBatchedGroup } from '../src/batch/AcTrBatchedGroup'
import { AcTrBatchedMesh } from '../src/batch/AcTrBatchedMesh'
import { getMaterialMetadata } from '../src/style/AcTrMaterialMetadata'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import {
  actrApplyVertexColors,
  actrFillVertexColorRange,
  actrGetVertexColorBinding,
  actrSetVertexColorBinding,
  actrStampGeometryVertexColors,
  AcTrSubEntityTraitsUtil
} from '../src/util'

function makeSolidTraits(layer: string, r: number, g: number, b: number) {
  const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
  traits.layer = layer
  traits.color.setRGB(r, g, b)
  ;(
    traits as AcGiSubEntityTraits & { isColorByLayer?: boolean }
  ).isColorByLayer = false
  traits.fillType = {
    solidFill: true,
    patternAngle: 0,
    definitionLines: []
  }
  return traits
}

function makeByLayerSolidTraits(layer: string) {
  const traits = makeSolidTraits(layer, 255, 0, 0)
  ;(
    traits as AcGiSubEntityTraits & { isColorByLayer?: boolean }
  ).isColorByLayer = true
  traits.color.setByLayer()
  return traits
}

function appendByLayerQuad(
  group: AcTrBatchedGroup,
  material: THREE.Material,
  rgb: number,
  objectId: string
) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)
  )
  geometry.setIndex(
    new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1)
  )
  actrApplyVertexColors(geometry, rgb)
  actrSetVertexColorBinding(geometry, {
    isByLayerColor: true,
    isForeground: false
  })
  expect(
    group.appendMeshGeometry(geometry, material, new THREE.Vector3(), {
      objectId
    })
  ).toBe(true)
  geometry.dispose()
}

function firstMeshBatch(
  group: AcTrBatchedGroup,
  materialId: number
): AcTrBatchedMesh {
  const batch = (
    group as unknown as {
      _meshWithIndexBatches: Map<number, THREE.Mesh[]>
    }
  )._meshWithIndexBatches.get(materialId)?.[0]
  expect(batch).toBeInstanceOf(AcTrBatchedMesh)
  return batch as unknown as AcTrBatchedMesh
}

describe('vertex-colour space', () => {
  // Shaders take vertex colours as linear and encode them to sRGB, so a raw
  // sRGB value comes out lighter: 0xff8000 as 0xffbc00.
  const rgb = 0xff8020

  it.each([
    [
      'writes a new attribute',
      (g: THREE.BufferGeometry) => actrApplyVertexColors(g, rgb)
    ],
    [
      'rewrites an existing attribute',
      (g: THREE.BufferGeometry) => {
        actrApplyVertexColors(g, 0xffffff)
        const color = g.getAttribute('color') as THREE.BufferAttribute
        actrFillVertexColorRange(color, 0, color.count, rgb)
      }
    ]
  ])('%s with the values of a material of the same colour', (_, write) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3)
    )
    write(geometry)

    const color = geometry.getAttribute('color') as THREE.BufferAttribute
    const material = new THREE.MeshBasicMaterial({ color: rgb })
    for (let i = 0; i < color.count; i++) {
      expect(color.getX(i)).toBeCloseTo(material.color.r, 6)
      expect(color.getY(i)).toBeCloseTo(material.color.g, 6)
      expect(color.getZ(i)).toBeCloseTo(material.color.b, 6)
    }
    expect(color.getY(0)).toBeCloseTo(0.2159, 4)
  })

  it('keeps every 8-bit level', () => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0], 3)
    )
    const back = new THREE.Color()
    for (let level = 0; level < 256; level++) {
      const gray = level * 0x010101
      actrApplyVertexColors(geometry, gray)
      const color = geometry.getAttribute('color') as THREE.BufferAttribute
      expect(back.fromBufferAttribute(color, 0).getHex()).toBe(gray)
    }
  })
})

describe('vertex-colour solid fill batching', () => {
  it('shares one solid fill material across distinct explicit colours', () => {
    const styleManager = new AcTrStyleManager()
    const red = styleManager.getFillMaterial(makeSolidTraits('0', 255, 0, 0))
    const blue = styleManager.getFillMaterial(makeSolidTraits('0', 0, 0, 255))

    expect(blue).toBe(red)
    expect(red.userData.usesVertexColors).toBe(true)
    expect((red as THREE.MeshBasicMaterial).vertexColors).toBe(true)
    expect((red as THREE.MeshBasicMaterial).color.getHex()).toBe(0xffffff)
  })

  it('keeps ByLayer and explicit solids in separate cache entries', () => {
    const styleManager = new AcTrStyleManager()
    const explicit = makeSolidTraits('0', 255, 255, 255)
    const byLayer = makeSolidTraits('0', 255, 255, 255)
    ;(
      byLayer as AcGiSubEntityTraits & { isColorByLayer?: boolean }
    ).isColorByLayer = true
    byLayer.color.setByLayer()

    const a = styleManager.getFillMaterial(explicit)
    const b = styleManager.getFillMaterial(byLayer)
    expect(a).not.toBe(b)
  })

  it('does not let ACI-7 poison later ACI-1 stamps on shared vc_explicit', () => {
    // makeall-plus SOLID 62A/62B: explicit red on layer 0. An earlier ACI-7
    // explicit fill created the shared material with isForeground; stamp then
    // wrote canvas-white into the red solids.
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000

    const aci7 = makeSolidTraits('0', 255, 255, 255)
    aci7.color.setForeground()
    ;(
      aci7 as AcGiSubEntityTraits & { isColorByLayer?: boolean }
    ).isColorByLayer = false

    const red = makeSolidTraits('0', 255, 0, 0)
    const shared = styleManager.getFillMaterial(aci7)
    expect(styleManager.getFillMaterial(red)).toBe(shared)
    expect(getMaterialMetadata(shared).usesVertexColors).toBe(true)
    expect(getMaterialMetadata(shared).isForeground).toBe(false)

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0], 3)
    )
    actrStampGeometryVertexColors(
      geometry,
      red,
      shared,
      styleManager.currentBackgroundColor
    )
    const color = geometry.getAttribute('color') as THREE.BufferAttribute
    expect(color.getX(0)).toBeCloseTo(1)
    expect(color.getY(0)).toBeCloseTo(0)
    expect(color.getZ(0)).toBeCloseTo(0)
    expect(actrGetVertexColorBinding(geometry)?.isForeground).toBe(false)
    geometry.dispose()
  })

  it('packs two differently coloured solids into one mesh batch', () => {
    const styleManager = new AcTrStyleManager()
    const group = new AcTrBatchedGroup()
    const redTraits = makeSolidTraits('0', 255, 0, 0)
    const blueTraits = makeSolidTraits('0', 0, 0, 255)
    const material = styleManager.getFillMaterial(redTraits)
    expect(styleManager.getFillMaterial(blueTraits)).toBe(material)

    const appendQuad = (rgb: number, objectId: string) => {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
          3
        )
      )
      geometry.setIndex(
        new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1)
      )
      actrApplyVertexColors(geometry, rgb)
      actrSetVertexColorBinding(geometry, {
        isByLayerColor: false,
        isForeground: false
      })
      expect(
        group.appendMeshGeometry(geometry, material, new THREE.Vector3(), {
          objectId
        })
      ).toBe(true)
      geometry.dispose()
    }

    appendQuad(0xff0000, 'red')
    appendQuad(0x0000ff, 'blue')

    expect(group.entityCount).toBe(2)
    expect(
      group.stats.mesh.indexed.count + group.stats.mesh.nonIndexed.count
    ).toBe(1)

    // Spot-check packed colours: first slot red, second blue.
    const batch = (
      group as unknown as {
        _meshWithIndexBatches: Map<number, THREE.Mesh[]>
      }
    )._meshWithIndexBatches.get(material.id)?.[0]
    expect(batch).toBeDefined()
    const color = batch!.geometry.getAttribute('color') as THREE.BufferAttribute
    expect(color.getX(0)).toBeCloseTo(1)
    expect(color.getY(0)).toBeCloseTo(0)
    expect(color.getZ(0)).toBeCloseTo(0)
    expect(color.getX(4)).toBeCloseTo(0)
    expect(color.getY(4)).toBeCloseTo(0)
    expect(color.getZ(4)).toBeCloseTo(1)
  })

  it('updates ByLayer slot isForeground when the layer becomes ACI-7', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000
    const group = new AcTrBatchedGroup()
    const material = styleManager.getFillMaterial(makeByLayerSolidTraits('WALL'))
    appendByLayerQuad(group, material, 0xff0000, 'by-layer-solid')

    const batch = firstMeshBatch(group, material.id)
    expect(batch.getGeometryRangeAt(0).isForeground).toBe(false)

    const layerAci7 = new AcCmColor().setForeground()
    group.rebindMaterialsForLayer(
      'WALL',
      { color: layerAci7 },
      mat => mat,
      styleManager
    )

    expect(batch.getGeometryRangeAt(0).isForeground).toBe(true)
    const color = batch.geometry.getAttribute('color') as THREE.BufferAttribute
    // Dark canvas → ACI-7 resolves to white.
    expect(color.getX(0)).toBeCloseTo(1)
    expect(color.getY(0)).toBeCloseTo(1)
    expect(color.getZ(0)).toBeCloseTo(1)

    group.repaintForegroundMaterials(0x000000)
    expect(color.getX(0)).toBeCloseTo(0)
    expect(color.getY(0)).toBeCloseTo(0)
    expect(color.getZ(0)).toBeCloseTo(0)
  })

  it('repaints FG SHX-like line batches after append synthesizes a colour attribute', () => {
    // colorwh.dwg handle 1DBA: ByLayer MText on ACI-7 layer — VC material
    // with white tint. Append now synthesizes a packed `color` attribute so
    // later siblings of the same material cannot fail validateGeometry.
    const material = new THREE.LineBasicMaterial({
      color: 0xffffff,
      vertexColors: true
    })
    material.userData.isForeground = true
    material.userData.usesVertexColors = true

    const group = new AcTrBatchedGroup()
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0], 3)
    )
    geometry.setIndex(
      new THREE.BufferAttribute(new Uint16Array([0, 1, 1, 2]), 1)
    )
    // Intentionally no colour attribute — matches mtext-renderer SHX strokes.
    expect(
      group.appendLineGeometry(geometry, material, new THREE.Vector3(), {
        objectId: '1DBA'
      })
    ).toBe(true)
    geometry.dispose()

    const batches = (
      group as unknown as {
        _lineWithIndexBatches: Map<number, THREE.LineSegments[]>
      }
    )._lineWithIndexBatches.get(material.id)
    expect(batches?.[0]).toBeDefined()
    const batch = batches![0]
    const color = batch.geometry.getAttribute('color') as THREE.BufferAttribute
    expect(color).toBeDefined()
    // No styleManager at append → FG falls back to white until switchbg.
    expect(color.getX(0)).toBeCloseTo(1)
    expect(color.getY(0)).toBeCloseTo(1)
    expect(color.getZ(0)).toBeCloseTo(1)

    // Light canvas → ACI-7 ink must become black.
    group.repaintForegroundMaterials(0x000000)
    expect(color.getX(0)).toBeCloseTo(0)
    expect(color.getY(0)).toBeCloseTo(0)
    expect(color.getZ(0)).toBeCloseTo(0)

    // Dark canvas → white.
    group.repaintForegroundMaterials(0xffffff)
    expect(color.getX(0)).toBeCloseTo(1)
    expect(color.getY(0)).toBeCloseTo(1)
    expect(color.getZ(0)).toBeCloseTo(1)
  })

  it('records rewritten colour spans so a pending pack range cannot hide them', () => {
    // Paper-space packing leaves `addUpdateRange` slices on the colour
    // buffer. A layout switch then rewrites ACI-7 slots to white; without
    // its own range the GPU keeps the packed black and the lines vanish
    // on the dark model canvas (issue2.dwg handles 1EF19 / 1EF1B).
    const color = new THREE.BufferAttribute(new Float32Array(12), 3)
    color.addUpdateRange(0, 3)
    actrFillVertexColorRange(color, 1, 2, 0xffffff)
    expect(color.getX(1)).toBeCloseTo(1)
    expect(color.updateRanges.map(range => [range.start, range.count])).toEqual(
      expect.arrayContaining([
        [0, 3],
        [3, 6]
      ])
    )

    const material = new THREE.LineBasicMaterial({
      color: 0xffffff,
      vertexColors: true
    })
    material.userData.isForeground = true
    material.userData.usesVertexColors = true
    material.userData.isByLayerColor = true

    const group = new AcTrBatchedGroup()
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0], 3)
    )
    geometry.setIndex(
      new THREE.BufferAttribute(new Uint16Array([0, 1, 1, 2]), 1)
    )
    geometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)
    )
    actrSetVertexColorBinding(geometry, {
      isByLayerColor: true,
      isForeground: true
    })
    expect(
      group.appendLineGeometry(geometry, material, new THREE.Vector3(), {
        objectId: '1EF1B'
      })
    ).toBe(true)
    geometry.dispose()

    const batches = (
      group as unknown as {
        _lineWithIndexBatches: Map<number, THREE.LineSegments[]>
      }
    )._lineWithIndexBatches.get(material.id)
    const batchColor = batches![0].geometry.getAttribute(
      'color'
    ) as THREE.BufferAttribute
    batchColor.clearUpdateRanges()
    batchColor.addUpdateRange(0, 3)

    group.repaintForegroundMaterials(0xffffff)
    expect(batchColor.getX(0)).toBeCloseTo(1)
    expect(
      batchColor.updateRanges.map(range => [range.start, range.count])
    ).toEqual(expect.arrayContaining([[0, 9]]))
  })
})
