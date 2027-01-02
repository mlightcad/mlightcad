import {
  AcCmColor,
  AcGiLineWeight,
  type AcGiSubEntityTraits
} from '@mlightcad/data-model'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'

import {
  getMaterialMetadata,
  setMaterialMetadata
} from '../src/style/AcTrMaterialMetadata'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util/AcTrEntityTraitsUtil'

describe('AcTrStyleManager', () => {
  it('reports a cache variant whenever line materials honor lineweights', () => {
    const styleManager = new AcTrStyleManager()
    expect(styleManager.cacheVariant).toBe('')

    // Block templates built while lineweights are forced on must not be
    // reused once the flag is restored.
    styleManager.forceShowLineWeight = true
    expect(styleManager.cacheVariant).toBe('lw')
    styleManager.forceShowLineWeight = false
    expect(styleManager.cacheVariant).toBe('')

    styleManager.showLineWeight = true
    expect(styleManager.cacheVariant).toBe('lw')
  })

  it('preserves entity color when updateLayerMaterial receives layer name only', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'ROAD'
    traits.color.setRGB(255, 0, 0)

    const original = styleManager.getLineMaterial(
      traits
    ) as THREE.LineBasicMaterial
    // Plain lines use vertex colours; material tint stays white.
    expect(original.userData.usesVertexColors).toBe(true)
    expect(original.color.getHex()).toBe(0xffffff)

    const updates = styleManager.updateLayerMaterial('ROAD', {
      layer: 'ROAD'
    })
    const updated = updates[original.id] as THREE.LineBasicMaterial

    expect(updated).toBeDefined()
    expect(updated.color.getHex()).toBe(0xffffff)
  })

  it('binds inherited materials onto the effective layer for later layer updates', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.color.setByLayer()

    const layerZeroMaterial = styleManager.getLineMaterial(traits)
    const yellow = new AcCmColor()
    yellow.setRGB(255, 255, 0)
    const roadMaterial = styleManager.getLayerBoundMaterial(
      layerZeroMaterial,
      'ROAD',
      {
        layer: 'ROAD',
        color: yellow
      }
    )

    expect(roadMaterial).toBeDefined()
    expect(roadMaterial).not.toBe(layerZeroMaterial)
    const roadMetadata = getMaterialMetadata(roadMaterial!)
    expect(roadMetadata.layer).toBe('ROAD')
    expect('isByLayer' in roadMetadata).toBe(false)
    expect(roadMetadata.isByLayerColor).toBe(true)
    expect(roadMetadata.usesVertexColors).toBe(true)
    expect((roadMaterial as THREE.LineBasicMaterial).color.getHex()).toBe(
      0xffffff
    )

    const green = new AcCmColor()
    green.setRGB(0, 255, 0)
    const remappedUpdates = styleManager.updateLayerMaterial('ROAD', {
      layer: 'ROAD',
      color: green
    })
    const updatedRoadMaterial = remappedUpdates[roadMaterial!.id]

    expect(updatedRoadMaterial).toBeDefined()
    expect(
      (updatedRoadMaterial as THREE.LineBasicMaterial).color.getHex()
    ).toBe(0xffffff)

    const blue = new AcCmColor()
    blue.setRGB(0, 0, 255)
    const layerZeroUpdates = styleManager.updateLayerMaterial('0', {
      layer: '0',
      color: blue
    })
    const updatedLayerZeroMaterial = layerZeroUpdates[layerZeroMaterial.id]

    expect(updatedLayerZeroMaterial).toBeDefined()
    expect(
      (updatedLayerZeroMaterial as THREE.LineBasicMaterial).color.getHex()
    ).toBe(0xffffff)
    expect(updatedLayerZeroMaterial).not.toBe(updatedRoadMaterial)
  })

  it('refreshes ByLayer color even when material already targets the effective layer', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'ROAD'
    traits.color.setByLayer()

    const original = styleManager.getLineMaterial(
      traits
    ) as THREE.LineBasicMaterial
    expect(original.color.getHex()).toBe(0xffffff)

    const yellow = new AcCmColor()
    yellow.setRGB(255, 255, 0)
    const refreshed = styleManager.getLayerBoundMaterial(original, 'ROAD', {
      layer: 'ROAD',
      color: yellow
    }) as THREE.LineBasicMaterial

    // Vertex-colour materials keep a white tint; batches rewrite slot colours.
    expect(refreshed.color.getHex()).toBe(0xffffff)
    expect(refreshed.userData.usesVertexColors).toBe(true)
  })

  it('does not share materials between ByLayer and explicit colours that resolve to the same rgb', () => {
    const styleManager = new AcTrStyleManager()
    const byLayerTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    byLayerTraits.layer = 'ROAD'
    byLayerTraits.color.setByLayer()

    const explicitTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    explicitTraits.layer = 'ROAD'
    explicitTraits.color.setRGB(255, 0, 0)

    const byLayerMaterial = styleManager.getLineMaterial(byLayerTraits)
    const explicitMaterial = styleManager.getLineMaterial(explicitTraits)

    expect(byLayerMaterial).not.toBe(explicitMaterial)

    const layerColor = new AcCmColor()
    layerColor.setRGB(255, 0, 0)
    const updates = styleManager.updateLayerMaterial('ROAD', {
      layer: 'ROAD',
      color: layerColor
    })

    expect(updates[byLayerMaterial.id]).toBe(byLayerMaterial)
    // Vertex-colour materials keep a white tint; ByLayer vs explicit stay
    // separate cache entries so INSERT / layer rebinds cannot cross-contaminate.
    expect((byLayerMaterial as THREE.LineBasicMaterial).color.getHex()).toBe(
      0xffffff
    )
    expect((explicitMaterial as THREE.LineBasicMaterial).color.getHex()).toBe(
      0xffffff
    )
    expect(byLayerMaterial.userData.usesVertexColors).toBe(true)
    expect(explicitMaterial.userData.usesVertexColors).toBe(true)
  })

  it('does not share materials across layers for the same explicit colour', () => {
    const styleManager = new AcTrStyleManager()
    const roadTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    roadTraits.layer = 'ROAD'
    roadTraits.color.setRGB(255, 0, 0)

    const wallTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    wallTraits.layer = 'WALL'
    wallTraits.color.setRGB(255, 0, 0)

    const roadMaterial = styleManager.getLineMaterial(roadTraits)
    const wallMaterial = styleManager.getLineMaterial(wallTraits)

    expect(roadMaterial).not.toBe(wallMaterial)
  })

  it('refreshes ByLayer line materials in place when the layer colour changes', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'Wall'
    traits.color.setByLayer()

    const original = styleManager.getLineMaterial(
      traits
    ) as THREE.LineBasicMaterial

    const red = new AcCmColor()
    red.setRGB(255, 0, 0)
    const updates = styleManager.updateLayerMaterial('Wall', {
      layer: 'Wall',
      color: red
    })
    const refreshed = updates[original.id] as THREE.LineBasicMaterial

    expect(refreshed).toBe(original)
    expect(refreshed.userData.usesVertexColors).toBe(true)
    expect(refreshed.color.getHex()).toBe(0xffffff)

    const green = new AcCmColor()
    green.setRGB(0, 255, 0)
    const secondUpdates = styleManager.updateLayerMaterial('Wall', {
      layer: 'Wall',
      color: green
    })

    expect(secondUpdates[original.id]).toBe(original)
    expect(refreshed.color.getHex()).toBe(0xffffff)
  })

  it('updates layer materials when traits still carry ByLayer color but metadata lost the flag', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'ROAD'
    traits.color.setByLayer()

    const original = styleManager.getLineMaterial(
      traits
    ) as THREE.LineBasicMaterial
    setMaterialMetadata(original, { isByLayerColor: false })

    const green = new AcCmColor()
    green.setRGB(0, 255, 0)
    const updates = styleManager.updateLayerMaterial('ROAD', {
      layer: 'ROAD',
      color: green
    })
    const updated = updates[original.id] as THREE.LineBasicMaterial

    expect(updated).toBeDefined()
    expect(updated.color.getHex()).toBe(0xffffff)
    expect(updated.userData.usesVertexColors).toBe(true)
  })

  it('preserves ByLayer resolved colour when lineweight change remaps the material key', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'Wall'
    traits.color.setByLayer()

    const original = styleManager.getLineMaterial(
      traits
    ) as THREE.LineBasicMaterial

    const red = new AcCmColor()
    red.setRGB(255, 0, 0)
    const colorUpdates = styleManager.updateLayerMaterial('Wall', {
      layer: 'Wall',
      color: red
    })
    expect(
      (colorUpdates[original.id] as THREE.LineBasicMaterial).color.getHex()
    ).toBe(0xffffff)

    const weightUpdates = styleManager.updateLayerMaterial('Wall', {
      layer: 'Wall',
      color: red.clone(),
      lineWeight: AcGiLineWeight.LineWeight070
    })
    const remapped = weightUpdates[original.id] as THREE.LineBasicMaterial

    expect(remapped).toBeDefined()
    expect(remapped).not.toBe(original)
    expect(remapped.color.getHex()).toBe(0xffffff)
    expect(remapped.userData.usesVertexColors).toBe(true)
  })

  it('remaps layer-0 foreground ByLayer materials to inherited INSERT layer color', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.color.setByLayer()
    traits.color.setForeground()

    const layerZeroMaterial = styleManager.getLineMaterial(
      traits
    ) as THREE.LineBasicMaterial
    const metadata = getMaterialMetadata(layerZeroMaterial)
    // Explicit ACI-7 shares vc_explicit — isForeground stays per-slot, not on
    // the shared material (otherwise ACI-1 solids stamp white).
    expect(metadata.isForeground).toBe(false)
    expect(metadata.isByLayerColor).toBe(false)
    expect(metadata.usesVertexColors).toBe(true)

    const yellow = new AcCmColor()
    yellow.setRGB(255, 255, 0)
    setMaterialMetadata(layerZeroMaterial, { isByLayerColor: true })

    const inherited = styleManager.getLayerBoundMaterial(
      layerZeroMaterial,
      'TestLayer1',
      {
        layer: 'TestLayer1',
        color: yellow
      }
    ) as THREE.LineBasicMaterial

    expect(inherited.color.getHex()).toBe(0xffffff)
    expect(getMaterialMetadata(inherited).usesVertexColors).toBe(true)
    expect(getMaterialMetadata(inherited).isForeground).toBe(false)
  })

  it('solid foreground hatches invert with the theme like linework', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0xffffff

    const hatchTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    hatchTraits.layer = 'A-WALL'
    hatchTraits.color = new AcCmColor().setForeground()
    hatchTraits.drawOrder = -1

    const lineworkFillTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    lineworkFillTraits.layer = 'A-WALL'
    lineworkFillTraits.color = new AcCmColor().setForeground()
    lineworkFillTraits.drawOrder = 0

    const hatchMaterial = styleManager.getFillMaterial(
      hatchTraits
    ) as THREE.MeshBasicMaterial
    const lineworkFillMaterial = styleManager.getFillMaterial(
      lineworkFillTraits
    ) as THREE.MeshBasicMaterial

    expect(hatchMaterial).not.toBe(lineworkFillMaterial)

    const hatchMetadata = getMaterialMetadata(hatchMaterial)
    expect(hatchMetadata.drawOrder).toBe(-1)
    expect(hatchMetadata.isBackgroundFill).toBe(false)
    // Explicit ACI-7 VC materials do not store isForeground on the shared
    // cache entry; slot bindings from actrStampGeometryVertexColors do.
    expect(hatchMetadata.isForeground).toBe(false)
    expect(hatchMetadata.usesVertexColors).toBe(true)
    expect(hatchMaterial.color.getHex()).toBe(0xffffff)

    const lineworkFillMetadata = getMaterialMetadata(lineworkFillMaterial)
    expect(lineworkFillMetadata.drawOrder).toBe(0)
    expect(lineworkFillMetadata.isForeground).toBe(false)
    expect(lineworkFillMetadata.isBackgroundFill).toBe(false)
    expect(lineworkFillMaterial.color.getHex()).toBe(0xffffff)

    // Theme flips leave the white material tint alone; BatchedGroup rewrites
    // per-slot vertex colours for isForeground slots.
    styleManager.currentBackgroundColor = 0x000000
    expect(hatchMaterial.color.getHex()).toBe(0xffffff)
    expect(lineworkFillMaterial.color.getHex()).toBe(0xffffff)
    expect(getMaterialMetadata(hatchMaterial).isForeground).toBe(false)
  })

  it('wipeout fills fuse with the canvas background and track theme flips (#671)', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0xffffff

    const wipeoutTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    wipeoutTraits.layer = '0'
    // Entity colour is typically ACI 7 / ByLayer — must not paint black.
    wipeoutTraits.color = new AcCmColor().setForeground()
    wipeoutTraits.drawOrder = 0
    wipeoutTraits.isBackgroundFill = true

    const material = styleManager.getFillMaterial(
      wipeoutTraits
    ) as THREE.MeshBasicMaterial
    const metadata = getMaterialMetadata(material)

    expect(metadata.isBackgroundFill).toBe(true)
    expect(metadata.isForeground).toBe(false)
    expect(material.color.getHex()).toBe(0xffffff)

    styleManager.currentBackgroundColor = 0x000000
    expect(material.color.getHex()).toBe(0x000000)

    styleManager.currentBackgroundColor = 0xffffff
    expect(material.color.getHex()).toBe(0xffffff)
  })

  it('ByLayer wipeouts stay paper-white under layer refresh to ACI 7', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0xffffff

    // Matches AcDbWipeout after worldDraw: color is already resolved to the
    // layer ACI-7 swatch, but isColorByLayer stays true. Without clearing
    // isByLayerColor on background fills, updateLayerMaterial would repaint
    // the wipeout black on light paper.
    const wipeoutTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    wipeoutTraits.layer = 'AM_0'
    wipeoutTraits.color = new AcCmColor().setForeground()
    ;(
      wipeoutTraits as AcGiSubEntityTraits & { isColorByLayer?: boolean }
    ).isColorByLayer = true
    wipeoutTraits.drawOrder = 0
    wipeoutTraits.isBackgroundFill = true
    wipeoutTraits.fillType = {
      solidFill: true,
      patternAngle: 0,
      definitionLines: []
    }

    const material = styleManager.getFillMaterial(
      wipeoutTraits
    ) as THREE.MeshBasicMaterial
    expect(getMaterialMetadata(material).isBackgroundFill).toBe(true)
    expect(getMaterialMetadata(material).isByLayerColor).toBe(false)
    expect(material.color.getHex()).toBe(0xffffff)

    styleManager.updateLayerMaterial('AM_0', {
      color: new AcCmColor().setForeground()
    })
    expect(getMaterialMetadata(material).isBackgroundFill).toBe(true)
    expect(getMaterialMetadata(material).isForeground).not.toBe(true)
    expect(material.color.getHex()).toBe(0xffffff)
  })

  it('MTEXT canvas masks stay paper-white under layer refresh to ACI 7', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0xffffff

    // Matches AcDbMText.drawBackgroundMask when useBackgroundColor: clears
    // ByLayer provenance and opts into canvas tracking while color remains
    // the entity's already-resolved swatch.
    const maskTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    maskTraits.layer = 'AM_0'
    maskTraits.color = new AcCmColor().setForeground()
    ;(
      maskTraits as AcGiSubEntityTraits & { isColorByLayer?: boolean }
    ).isColorByLayer = false
    maskTraits.drawOrder = 0
    maskTraits.isBackgroundFill = true
    maskTraits.fillType = {
      solidFill: true,
      patternAngle: 0,
      definitionLines: []
    }

    const material = styleManager.getFillMaterial(
      maskTraits
    ) as THREE.MeshBasicMaterial
    expect(getMaterialMetadata(material).isBackgroundFill).toBe(true)
    expect(getMaterialMetadata(material).isByLayerColor).toBe(false)
    expect(material.color.getHex()).toBe(0xffffff)

    styleManager.updateLayerMaterial('AM_0', {
      color: new AcCmColor().setForeground()
    })
    expect(getMaterialMetadata(material).isBackgroundFill).toBe(true)
    expect(getMaterialMetadata(material).isForeground).not.toBe(true)
    expect(material.color.getHex()).toBe(0xffffff)
  })

  it('keeps coloured MTEXT masks apart from solid fills of the same colour', () => {
    const styleManager = new AcTrStyleManager()
    const solidTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    solidTraits.color = new AcCmColor()
    solidTraits.color.colorIndex = 5
    solidTraits.drawOrder = 0
    solidTraits.fillType = {
      solidFill: true,
      patternAngle: 0,
      definitionLines: []
    }
    const maskTraits = { ...solidTraits, isTextMask: true }

    const solid = styleManager.getFillMaterial(solidTraits)
    const mask = styleManager.getFillMaterial(maskTraits)

    expect(mask).not.toBe(solid)
    expect(getMaterialMetadata(mask).isTextMask).toBe(true)
    expect(getMaterialMetadata(mask).isBackgroundFill).toBe(false)
    expect(getMaterialMetadata(solid).isTextMask).not.toBe(true)
  })

  it('keeps patterned foreground hatches as visible shader linework', () => {
    // Patterned hatches differ from solid foreground fills: their visible
    // component is the pattern lines themselves, which behave like linework
    // and must stay legible against both canvases. So they invert with the
    // theme (foreground tracking) instead of fusing with the bg.
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0xffffff

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'A-HATCH'
    traits.color = new AcCmColor().setForeground()
    traits.drawOrder = -1
    traits.fillType = {
      solidFill: false,
      patternAngle: 0,
      definitionLines: [
        {
          angle: Math.PI / 4,
          base: { x: 0, y: 0 },
          offset: { x: 0, y: 3.175 },
          dashLengths: []
        }
      ]
    }

    const material = styleManager.getFillMaterial(
      traits
    ) as THREE.ShaderMaterial

    expect(material).toBeInstanceOf(THREE.ShaderMaterial)
    expect(material.uniforms.u_color.value.getHex()).toBe(0x000000)

    const metadata = getMaterialMetadata(material)
    expect(metadata.drawOrder).toBe(-1)
    expect(metadata.isBackgroundFill).toBe(false)
    expect(metadata.isForeground).toBe(true)
  })

  it('paints hatch HPBACKGROUNDCOLOR under pattern gaps', () => {
    // Hatch 2C43C (ANGLE @ scale 410) has no pattern lines inside its
    // boundary; without the hatch background the area stayed transparent
    // and looked like the sheet behind it.
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000

    const bg = new AcCmColor()
    bg.colorIndex = 40
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.color = new AcCmColor()
    traits.color.colorIndex = 40
    traits.drawOrder = -1
    traits.fillType = {
      solidFill: false,
      patternAngle: 0,
      backgroundColor: bg,
      definitionLines: [
        {
          angle: 0,
          base: { x: 0, y: 0 },
          offset: { x: 0, y: 2863.85 },
          dashLengths: [2082.8, -781.05]
        }
      ]
    }

    const material = styleManager.getFillMaterial(
      traits,
      new THREE.Vector2(0, 0)
    ) as THREE.ShaderMaterial

    expect(material).toBeInstanceOf(THREE.ShaderMaterial)
    expect(material.uniforms.u_hasBackground.value).toBe(1)
    // ACI 40 = RGB(255, 191, 0)
    expect(material.uniforms.u_backgroundColor.value.getHex()).toBe(0xffbf00)
    expect(material.uniforms.u_color.value.getHex()).toBe(0xffbf00)
  })

  it('keeps hatch HPBACKGROUNDCOLOR after updateLayerMaterial rematerialize', () => {
    // Layer-0 hatches are ByLayer for linetype/transparency, so opening a
    // drawing triggers updateLayerMaterial. deepClone used to strip
    // fillType.backgroundColor into a plain object that resolved as white.
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000

    const bg = new AcCmColor()
    bg.colorIndex = 40
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.color = new AcCmColor()
    traits.color.colorIndex = 40
    traits.drawOrder = -1
    traits.fillType = {
      solidFill: false,
      patternAngle: 0,
      backgroundColor: bg,
      definitionLines: [
        {
          angle: 0,
          base: { x: 0, y: 0 },
          offset: { x: 0, y: 2863.85 },
          dashLengths: [2082.8, -781.05]
        }
      ]
    }

    styleManager.getFillMaterial(traits, new THREE.Vector2(0, 0))

    const layerColor = new AcCmColor()
    layerColor.colorIndex = 7
    styleManager.updateLayerMaterial('0', { color: layerColor })

    const after = styleManager.getFillMaterial(
      traits,
      new THREE.Vector2(0, 0)
    ) as THREE.ShaderMaterial

    expect(after.uniforms.u_hasBackground.value).toBe(1)
    expect(after.uniforms.u_backgroundColor.value.getHex()).toBe(0xffbf00)
    expect(after.uniforms.u_color.value.getHex()).toBe(0xffbf00)
  })

  it('passes a dash length of 0 (dot) straight through instead of substituting a dash (#728)', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.fillType = {
      solidFill: false,
      patternAngle: 0,
      definitionLines: [
        {
          angle: 0,
          base: { x: 0, y: 0 },
          offset: { x: 0, y: 0.25 },
          // AutoCAD "DOT" convention: a 0-length dot, then a 0.25 gap.
          dashLengths: [0, -0.25]
        }
      ]
    }

    const material = styleManager.getFillMaterial(
      traits
    ) as THREE.ShaderMaterial
    const patternLine = material.uniforms.u_patternLines.value[0] as {
      dashLengths: number[]
      patternLength: number
    }

    expect(patternLine.dashLengths[0]).toBe(0)
    expect(patternLine.dashLengths[1]).toBe(-0.25)
    // Total period is just the real (non-dot) length -- a dot consumes no
    // along-line distance, so it must not inflate patternLength either.
    expect(patternLine.patternLength).toBeCloseTo(0.25)
  })

  it('keeps all line families for large hatch patterns instead of truncating at 1024 uniforms (#743)', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.fillType = {
      solidFill: false,
      patternAngle: 0,
      definitionLines: Array.from({ length: 150 }, (_, i) => ({
        angle: (i * Math.PI) / 150,
        base: { x: 0, y: 0 },
        offset: { x: 0, y: 10 },
        dashLengths: [5, -2, 0, -2]
      }))
    }

    const material = styleManager.getFillMaterial(
      traits,
      new THREE.Vector2(0, 0)
    ) as THREE.ShaderMaterial

    expect(material.uniforms.u_patternLines.value).toHaveLength(150)
    expect(material.uniforms.u_patternData.value).toBeInstanceOf(
      THREE.DataTexture
    )
  })

  it('solid hatch with explicit truecolor stays at literal RGB across themes', () => {
    // A DWG author who picked an explicit RGB via the truecolor picker
    // (e.g. 255,255,255 from the colour palette) gets a literal hatch.
    // `traits.color.isForeground` is only true for the ACI 7 / foreground
    // pseudo-colour, so an explicit truecolor is not repainted by theme flips.
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0xffffff

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'A-WALL'
    // Explicit truecolor — NOT foreground.
    traits.color.setRGB(0x80, 0x80, 0x80)
    traits.drawOrder = -1

    const material = styleManager.getFillMaterial(
      traits
    ) as THREE.MeshBasicMaterial

    const metadata = getMaterialMetadata(material)
    expect(metadata.isBackgroundFill).toBe(false)
    expect(metadata.isForeground).toBe(false)
    expect(metadata.usesVertexColors).toBe(true)
    expect(material.color.getHex()).toBe(0xffffff)

    // Theme flip must not mark literal truecolor as foreground.
    styleManager.currentBackgroundColor = 0x000000
    expect(material.color.getHex()).toBe(0xffffff)
    expect(getMaterialMetadata(material).isForeground).toBe(false)
  })

  /**
   * Regression for #464: ByLayer entities on ACI-7 layers bake white at
   * material-create time. A later layer sync (the background-change bridge)
   * must mark them foreground-tracked and invert with the theme — without
   * that, light canvases leave white-on-white text/hatches.
   */
  it('tracks ByLayer-on-ACI-7 line materials as foreground across theme flips (#464)', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'A-ANNO'
    traits.color.setByLayer()

    const material = styleManager.getLineMaterial(
      traits
    ) as THREE.LineBasicMaterial
    expect(material.color.getHex()).toBe(0xffffff)
    expect(getMaterialMetadata(material).isForeground).toBe(false)

    const layerColor = new AcCmColor().setForeground()
    styleManager.updateLayerMaterial('A-ANNO', {
      layer: 'A-ANNO',
      color: layerColor
    })

    expect(getMaterialMetadata(material).isForeground).toBe(true)
    expect(material.color.getHex()).toBe(0xffffff)
    expect(material.userData.usesVertexColors).toBe(true)

    styleManager.currentBackgroundColor = 0xffffff
    expect(material.color.getHex()).toBe(0xffffff)
    expect(getMaterialMetadata(material).isForeground).toBe(true)

    styleManager.currentBackgroundColor = 0x000000
    expect(material.color.getHex()).toBe(0xffffff)
  })

  it('tracks ByLayer-on-ACI-7 hatch fills as foreground across theme flips (#464)', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'A-HATCH'
    traits.color.setByLayer()
    traits.drawOrder = -1

    const material = styleManager.getFillMaterial(
      traits
    ) as THREE.MeshBasicMaterial
    expect(getMaterialMetadata(material).isForeground).toBe(false)

    const layerColor = new AcCmColor().setForeground()
    styleManager.updateLayerMaterial('A-HATCH', {
      layer: 'A-HATCH',
      color: layerColor
    })

    expect(getMaterialMetadata(material).isForeground).toBe(true)
    expect(material.color.getHex()).toBe(0xffffff)
    expect(material.userData.usesVertexColors).toBe(true)

    styleManager.currentBackgroundColor = 0xffffff
    expect(material.color.getHex()).toBe(0xffffff)
    expect(getMaterialMetadata(material).isForeground).toBe(true)

    styleManager.currentBackgroundColor = 0x000000
    expect(material.color.getHex()).toBe(0xffffff)
  })

  it('marks newly layer-bound ByLayer-on-ACI-7 materials as foreground (#464)', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0xffffff

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.color.setByLayer()
    const base = styleManager.getLineMaterial(traits)

    const layerColor = new AcCmColor().setForeground()
    const bound = styleManager.getLayerBoundMaterial(base, 'TXT', {
      layer: 'TXT',
      color: layerColor
    }) as THREE.LineBasicMaterial

    expect(bound).toBeDefined()
    expect(getMaterialMetadata(bound!).isForeground).toBe(true)
    expect(bound!.color.getHex()).toBe(0xffffff)
    expect(bound!.userData.usesVertexColors).toBe(true)

    styleManager.currentBackgroundColor = 0x000000
    expect(bound!.color.getHex()).toBe(0xffffff)
    expect(getMaterialMetadata(bound!).isForeground).toBe(true)
  })

  it('clears foreground tracking when an ACI-7 layer becomes an absolute colour', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'A-ANNO'
    traits.color.setByLayer()
    const material = styleManager.getLineMaterial(
      traits
    ) as THREE.LineBasicMaterial

    styleManager.updateLayerMaterial('A-ANNO', {
      layer: 'A-ANNO',
      color: new AcCmColor().setForeground()
    })
    expect(getMaterialMetadata(material).isForeground).toBe(true)

    const yellow = new AcCmColor()
    yellow.setRGB(255, 255, 0)
    styleManager.updateLayerMaterial('A-ANNO', {
      layer: 'A-ANNO',
      color: yellow
    })

    expect(getMaterialMetadata(material).isForeground).toBe(false)
    expect(material.color.getHex()).toBe(0xffffff)
    expect(material.userData.usesVertexColors).toBe(true)

    styleManager.currentBackgroundColor = 0xffffff
    expect(material.color.getHex()).toBe(0xffffff)
  })

  it('creates a new patterned hatch material when pattern offset changes', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'A-HATCH'
    traits.color.setRGB(0, 255, 0)
    traits.drawOrder = -1
    traits.fillType = {
      solidFill: false,
      patternAngle: 0,
      definitionLines: [
        {
          angle: Math.PI / 4,
          base: { x: 0, y: 0 },
          offset: { x: 0, y: 3.175 },
          dashLengths: []
        }
      ]
    }

    const material = styleManager.getFillMaterial(traits)
    traits.fillType.definitionLines[0].offset.y = 6.35
    const scaledMaterial = styleManager.getFillMaterial(traits)

    expect(scaledMaterial).toBeInstanceOf(THREE.ShaderMaterial)
    expect(scaledMaterial).not.toBe(material)
  })

  it('creates gradient hatch shader materials with per-boundary uniforms', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'A-GRAD'
    traits.color.setRGB(255, 0, 0)
    traits.drawOrder = -1
    traits.fillType = {
      solidFill: false,
      patternAngle: 0,
      definitionLines: [],
      gradient: {
        name: 'LINEAR',
        angle: Math.PI / 4,
        shift: 0.25,
        oneColorMode: false,
        shadeTintValue: 0,
        endColor: 0x0000ff
      }
    }

    const material = styleManager.getFillMaterial(traits, new THREE.Vector2(), {
      minX: 1,
      minY: 2,
      maxX: 5,
      maxY: 8
    }) as THREE.ShaderMaterial
    const otherBoundsMaterial = styleManager.getFillMaterial(
      traits,
      new THREE.Vector2(),
      { minX: 0, minY: 0, maxX: 5, maxY: 8 }
    )

    expect(material).toBeInstanceOf(THREE.ShaderMaterial)
    expect(material).not.toBe(otherBoundsMaterial)
    expect(material.vertexShader).toContain('attribute vec2 gradientPosition')
    expect(material.uniforms.u_startColor.value.getHex()).toBe(0xff0000)
    expect(material.uniforms.u_endColor.value.getHex()).toBe(0x0000ff)
    expect(material.uniforms.u_angle.value).toBeCloseTo(Math.PI / 4)
    expect(material.uniforms.u_shift.value).toBeCloseTo(0.25)

    const metadata = getMaterialMetadata(material)
    expect(metadata.drawOrder).toBe(-1)
    expect(metadata.isBackgroundFill).toBe(false)
  })

  it('keeps gradient start/end colours under ByLayer ACI-7 refresh', () => {
    // gradient.dwg: hatches on layer 0 (ACI 7) with blue→yellow definition
    // colours were flattened to solid white when layer/foreground paint hit
    // both u_startColor and u_endColor via setMaterialColor.
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.color.setByLayer()
    traits.drawOrder = -1
    traits.fillType = {
      solidFill: false,
      patternAngle: 0,
      definitionLines: [],
      gradient: {
        name: 'LINEAR',
        angle: 0,
        shift: 0,
        oneColorMode: false,
        shadeTintValue: 0,
        startColor: 0x0000ff,
        endColor: 0xffff00
      }
    }

    const material = styleManager.getFillMaterial(traits, new THREE.Vector2(), {
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 5
    }) as THREE.ShaderMaterial

    expect(material.uniforms.u_startColor.value.getHex()).toBe(0x0000ff)
    expect(material.uniforms.u_endColor.value.getHex()).toBe(0xffff00)
    expect(getMaterialMetadata(material).isByLayerColor).toBe(false)
    expect(getMaterialMetadata(material).isForeground).toBe(false)

    // AcDbHatch now emits drawOrder = 0; direct ACI-7 gradient hatches must
    // still keep their gradient colours instead of tracking foreground.
    const fgGradientTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    fgGradientTraits.layer = '0'
    fgGradientTraits.color.setForeground()
    fgGradientTraits.drawOrder = 0
    fgGradientTraits.fillType = traits.fillType
    const fgGradientMaterial = styleManager.getFillMaterial(
      fgGradientTraits,
      new THREE.Vector2(),
      { minX: 0, minY: 0, maxX: 10, maxY: 5 }
    ) as THREE.ShaderMaterial
    expect(getMaterialMetadata(fgGradientMaterial).isForeground).toBe(false)
    expect(fgGradientMaterial.uniforms.u_startColor.value.getHex()).toBe(
      0x0000ff
    )
    expect(fgGradientMaterial.uniforms.u_endColor.value.getHex()).toBe(0xffff00)

    const layerAci7 = new AcCmColor().setForeground()
    styleManager.updateLayerMaterial('0', { color: layerAci7 })
    expect(material.uniforms.u_startColor.value.getHex()).toBe(0x0000ff)
    expect(material.uniforms.u_endColor.value.getHex()).toBe(0xffff00)

    // Even if metadata were wrongly marked for foreground tracking, theme
    // flips must not flatten the hatch-definition colours.
    setMaterialMetadata(material, { isForeground: true, isByLayerColor: true })
    styleManager.currentBackgroundColor = 0xffffff
    expect(material.uniforms.u_startColor.value.getHex()).toBe(0x0000ff)
    expect(material.uniforms.u_endColor.value.getHex()).toBe(0xffff00)
  })

  it('uses cheap basic materials when LWDISPLAY is off at convert time', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineWeight = AcGiLineWeight.LineWeight211

    const hairline = styleManager.getLineMaterial(traits)
    expect(hairline).toBeInstanceOf(THREE.LineBasicMaterial)
  })

  it('restores fat linewidth when LWDISPLAY is toggled off after convert-on', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineWeight = AcGiLineWeight.LineWeight211

    const fat = styleManager.getLineMaterial(traits)
    expect(fat).toBeInstanceOf(LineMaterial)
    // AutoCAD default model-space display scale: 2.11 mm → 14 px
    expect((fat as LineMaterial).linewidth).toBe(14)

    styleManager.showLineWeight = false
    expect((fat as LineMaterial).linewidth).toBe(1)

    styleManager.showLineWeight = true
    expect((fat as LineMaterial).linewidth).toBe(14)
  })

  it('uses locked fat line materials when forceShowLineWeight is on even if LWDISPLAY is off', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineWeight = AcGiLineWeight.LineWeight211

    const hairline = styleManager.getLineMaterial(traits)
    expect(hairline).toBeInstanceOf(THREE.LineBasicMaterial)

    styleManager.forceShowLineWeight = true
    const fat = styleManager.getLineMaterial(traits)
    expect(fat).toBeInstanceOf(LineMaterial)
    expect((fat as LineMaterial).linewidth).toBe(14)

    // Locked overlay strokes ignore LWDISPLAY.
    styleManager.showLineWeight = true
    styleManager.showLineWeight = false
    expect((fat as LineMaterial).linewidth).toBe(14)
  })

  it('lets complex-linetype fat strokes follow LWDISPLAY', () => {
    // Complex TEXT/SHAPE linetypes request fat Line2 geometry for
    // antialiasing. That must not freeze authored width: the status-bar
    // Hide Lineweight toggle still has to thin those strokes (2.11 mm).
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineWeight = AcGiLineWeight.LineWeight211

    const complex = styleManager.getLineMaterial(
      traits,
      false,
      true
    ) as LineMaterial
    expect(complex).toBeInstanceOf(LineMaterial)
    expect(complex.linewidth).toBe(14)
    expect(getMaterialMetadata(complex).lockLineWeightDisplay).not.toBe(true)

    styleManager.showLineWeight = false
    expect(complex.linewidth).toBe(1)

    styleManager.showLineWeight = true
    expect(complex.linewidth).toBe(14)

    // Overlay markup still locks width, and must not reuse the unlocked
    // complex-linetype cache entry.
    styleManager.forceShowLineWeight = true
    const overlay = styleManager.getLineMaterial(traits) as LineMaterial
    expect(overlay).not.toBe(complex)
    expect(overlay.linewidth).toBe(14)
    styleManager.showLineWeight = false
    expect(overlay.linewidth).toBe(14)
    expect(complex.linewidth).toBe(1)
  })

  it('creates complex-linetype fat strokes as hairlines when LWDISPLAY is off', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineWeight = AcGiLineWeight.LineWeight211

    const complex = styleManager.getLineMaterial(
      traits,
      false,
      true
    ) as LineMaterial
    expect(complex).toBeInstanceOf(LineMaterial)
    expect(complex.linewidth).toBe(1)
    expect(getMaterialMetadata(complex).lockLineWeightDisplay).not.toBe(true)

    styleManager.showLineWeight = true
    expect(complex.linewidth).toBe(14)
  })

  it('keeps complex-linetype fat strokes unlocked after layer rebind', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.lineWeight = AcGiLineWeight.LineWeight211
    traits.color.setByLayer()

    const complex = styleManager.getLineMaterial(traits, false, true)
    const bound = styleManager.getLayerBoundMaterial(complex, 'JJ', {
      layer: 'JJ',
      lineWeight: AcGiLineWeight.LineWeight211
    }) as LineMaterial

    expect(bound).toBeInstanceOf(LineMaterial)
    expect(getMaterialMetadata(bound).lockLineWeightDisplay).not.toBe(true)
    expect(bound.linewidth).toBe(14)

    styleManager.showLineWeight = false
    expect(bound.linewidth).toBe(1)
  })

  it('scales unlocked complex-linetype fat strokes in paper space', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    const pixelsPerDrawingUnit = 83.1
    styleManager.applyPaperSpaceLineWeights(pixelsPerDrawingUnit, 25.4)

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'JJ'
    traits.lineWeight = AcGiLineWeight.LineWeight211
    const complex = styleManager.getLineMaterial(
      traits,
      false,
      true
    ) as LineMaterial

    expect(complex.linewidth).toBeCloseTo(
      (2.11 / 25.4) * pixelsPerDrawingUnit,
      6
    )
    styleManager.showLineWeight = false
    expect(complex.linewidth).toBe(1)
  })

  it('keeps ByLayer / layer-DEFAULT strokes on LineBasicMaterial (makeall-plus)', () => {
    // makeall-plus layers store DEFAULT (-3). Mapping that to LWDEFAULT and
    // building LineMaterial let getLayerBoundMaterial / updateLayerMaterial
    // swap fat shaders onto existing LineSegments batches (invisible).
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.lineWeight = AcGiLineWeight.ByLayer

    const base = styleManager.getLineMaterial(traits)
    expect(base).toBeInstanceOf(THREE.LineBasicMaterial)

    const bound = styleManager.getLayerBoundMaterial(base, '0', {
      lineWeight: AcGiLineWeight.ByLineWeightDefault
    })
    expect(bound).toBeInstanceOf(THREE.LineBasicMaterial)

    const updates = styleManager.updateLayerMaterial('0', {
      lineWeight: AcGiLineWeight.ByLineWeightDefault
    })
    const updated = updates[base.id]
    expect(updated).toBeInstanceOf(THREE.LineBasicMaterial)
  })

  it('uses fat ByLayer strokes when the layer table has an absolute weight (colorwh)', () => {
    // colorwh.dwg handle 6A9: Circle ByLayer on Viewports (2.00 mm). PDF
    // already resolved the layer table; the viewer must do the same for
    // LWDISPLAY instead of treating every ByLayer as 1px hairline.
    const styleManager = new AcTrStyleManager()
    styleManager.options.resolveLayerLineWeight = layerName =>
      layerName === 'Viewports' ? AcGiLineWeight.LineWeight200 : undefined
    styleManager.showLineWeight = true
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'Viewports'
    traits.lineWeight = AcGiLineWeight.ByLayer

    const fat = styleManager.getLineMaterial(traits)
    expect(fat).toBeInstanceOf(LineMaterial)
    // 2.00 mm → 14 px at AutoCAD's default model-space display scale
    expect((fat as LineMaterial).linewidth).toBe(14)
    expect(getMaterialMetadata(fat).lineWeightMm).toBeCloseTo(2, 5)
    expect(getMaterialMetadata(fat).isByLayerLineWeight).toBe(true)
  })

  it('keeps ByLayer hairline when the layer table weight is still DEFAULT', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.options.resolveLayerLineWeight = () =>
      AcGiLineWeight.ByLineWeightDefault
    styleManager.showLineWeight = true
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = '0'
    traits.lineWeight = AcGiLineWeight.ByLayer

    expect(styleManager.getLineMaterial(traits)).toBeInstanceOf(
      THREE.LineBasicMaterial
    )
  })

  it('keeps LineWeight000 (viewport frame hairline) on LineBasicMaterial', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'Viewports'
    traits.lineWeight = AcGiLineWeight.LineWeight000

    expect(styleManager.getLineMaterial(traits)).toBeInstanceOf(
      THREE.LineBasicMaterial
    )
  })

  it('scales lineweights created after the last paper-space sync', () => {
    // A worker / progressive batch can land after the last paint's
    // applyPaperSpaceLineWeights. Its new material must not keep the
    // model-space width, otherwise layout thickness depends on parse timing.
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    const pixelsPerDrawingUnit = 83.1
    const mmPerDrawingUnit = 25.4
    styleManager.applyPaperSpaceLineWeights(
      pixelsPerDrawingUnit,
      mmPerDrawingUnit
    )

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'LATE'
    traits.lineWeight = AcGiLineWeight.LineWeight211
    const fat = styleManager.getLineMaterial(traits) as LineMaterial

    expect(fat).toBeInstanceOf(LineMaterial)
    expect(getMaterialMetadata(fat).lineWeightMm).toBeCloseTo(2.11, 5)
    // 2.11 mm on inch paper: / 25.4 * 83.1 ≈ 6.90 px, not the 14 px
    // model-space display width.
    expect(fat.linewidth).toBeCloseTo((2.11 / 25.4) * pixelsPerDrawingUnit, 6)
    expect(fat.linewidth).not.toBe(getMaterialMetadata(fat).lineWeightPixels)

    styleManager.clearPaperSpaceLineWeights()
    // Cached materials must return to fixed-pixel widths too, not just new ones.
    expect(fat.linewidth).toBe(14)
    const modelTraits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    modelTraits.layer = 'MODEL'
    modelTraits.lineWeight = AcGiLineWeight.LineWeight211
    const modelFat = styleManager.getLineMaterial(modelTraits) as LineMaterial
    expect(modelFat.linewidth).toBe(14)
  })

  it('keeps late materials in sync when LWDISPLAY toggles inside a layout', () => {
    // The document-open path sets renderer.showLineWeight directly, without
    // going through AcTrView2d.syncPaperSpaceLineWeights. Dashed lines on a
    // broken-pattern-shader GPU still build fat materials while LWDISPLAY is
    // off, so a stale recorded `show` would make them ignore the toggle.
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    styleManager.options.linePatternShaderBroken = true
    const pixelsPerDrawingUnit = 83.1
    styleManager.applyPaperSpaceLineWeights(pixelsPerDrawingUnit, 25.4)

    const makeTraits = (layer: string) => {
      const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
      traits.layer = layer
      traits.lineWeight = AcGiLineWeight.LineWeight211
      traits.lineType.name = 'DASHED'
      traits.lineType.pattern = [
        { elementLength: 0.5, elementTypeFlag: 0 },
        { elementLength: -0.25, elementTypeFlag: 0 }
      ]
      return traits
    }

    styleManager.showLineWeight = false
    const off = styleManager.getLineMaterial(
      makeTraits('LATE_OFF')
    ) as LineMaterial
    expect(off).toBeInstanceOf(LineMaterial)
    expect(off.linewidth).toBe(1)

    styleManager.showLineWeight = true
    // Cached materials must return to paper-space millimetre widths, not the
    // 14 px model-space display width AutoCAD uses only on the Model tab.
    expect(off.linewidth).toBeCloseTo((2.11 / 25.4) * pixelsPerDrawingUnit, 6)
    const on = styleManager.getLineMaterial(
      makeTraits('LATE_ON')
    ) as LineMaterial
    expect(on.linewidth).toBeCloseTo((2.11 / 25.4) * pixelsPerDrawingUnit, 6)
  })

  it('drops recorded paper-space scale when the style cache is disposed', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    styleManager.applyPaperSpaceLineWeights(83.1, 25.4)
    styleManager.dispose()

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'AFTER_DISPOSE'
    traits.lineWeight = AcGiLineWeight.LineWeight211
    const fat = styleManager.getLineMaterial(traits) as LineMaterial
    expect(fat).toBeInstanceOf(LineMaterial)
    expect(fat.linewidth).toBe(14)
  })

  it('scales dashed line materials created after the last paper-space sync', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.showLineWeight = true
    styleManager.options.linePatternShaderBroken = true
    const pixelsPerDrawingUnit = 83.1
    styleManager.applyPaperSpaceLineWeights(pixelsPerDrawingUnit, 25.4)

    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.layer = 'LATE_DASHED'
    traits.lineWeight = AcGiLineWeight.LineWeight211
    traits.lineType.name = 'DASHED'
    traits.lineType.pattern = [
      { elementLength: 0.5, elementTypeFlag: 0 },
      { elementLength: -0.25, elementTypeFlag: 0 }
    ]
    const dashed = styleManager.getLineMaterial(traits) as LineMaterial
    expect(dashed).toBeInstanceOf(LineMaterial)
    expect(dashed.dashed).toBe(true)
    expect(dashed.linewidth).toBeCloseTo(
      (2.11 / 25.4) * pixelsPerDrawingUnit,
      6
    )
  })
})
