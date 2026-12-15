import * as THREE from 'three'

import { AcTrRenderer } from '../src/renderer/AcTrRenderer'
import { AcTrLinePatternShaders } from '../src/style/AcTrLinePatternShaders'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util'
import { AcTrMaterialUtil } from '../src/util/AcTrMaterialUtil'

/**
 * Builds ByLayer-style traits with a short dash pattern (HIDDEN-scale).
 *
 * At camera zoom 1 the pattern LOD collapses to a solid stroke; at a typical
 * zoom-fit scale the dash pattern must stay active.
 */
function makeHiddenScaleTraits() {
  const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
  traits.lineType = {
    ...traits.lineType,
    name: 'HIDDEN',
    pattern: [
      { elementLength: 0.25, elementTypeFlag: 0 },
      { elementLength: -0.125, elementTypeFlag: 0 }
    ]
  }
  traits.lineTypeScale = 1
  return traits
}

describe('camera zoom uniform for line-pattern LOD', () => {
  it('shares one zoom uniform across style-cache materials and batch clones', () => {
    const styleManager = new AcTrStyleManager()
    const material = styleManager.getLineMaterial(
      makeHiddenScaleTraits()
    ) as THREE.ShaderMaterial

    expect(material).toBeInstanceOf(THREE.ShaderMaterial)
    expect(material.uniforms.u_cameraZoom).toBe(
      styleManager.options.cameraZoomUniform
    )

    const owned = AcTrMaterialUtil.cloneMaterial(
      material
    ) as THREE.ShaderMaterial
    expect(owned.uniforms.u_cameraZoom).toBe(
      styleManager.options.cameraZoomUniform
    )

    styleManager.options.cameraZoomUniform.value = 12.5
    expect(material.uniforms.u_cameraZoom.value).toBe(12.5)
    expect(owned.uniforms.u_cameraZoom.value).toBe(12.5)
  })

  it('updates the shared uniform when the renderer syncs camera zoom', () => {
    const renderer = AcTrRenderer.createForExport({ width: 800, height: 600 })
    const styleManager = renderer.styleManager
    const material = styleManager.getLineMaterial(
      makeHiddenScaleTraits()
    ) as THREE.ShaderMaterial
    const owned = AcTrMaterialUtil.cloneMaterial(
      material
    ) as THREE.ShaderMaterial

    renderer.syncCameraZoom(9.3)

    expect(styleManager.options.cameraZoomUniform.value).toBe(9.3)
    expect(material.uniforms.u_cameraZoom.value).toBe(9.3)
    expect(owned.uniforms.u_cameraZoom.value).toBe(9.3)
  })

  it('keeps pattern LOD active at zoom-fit scales for short patterns', () => {
    // Mirrors the shader gate:
    //   patternLength * u_viewportScale * u_cameraZoom / 1.5 < 1.0  → solid
    const pattern = [
      { elementLength: 0.25, elementTypeFlag: 0 },
      { elementLength: -0.125, elementTypeFlag: 0 }
    ]
    const material = AcTrLinePatternShaders.createLineShaderMaterial(
      pattern,
      0xffffff,
      1,
      1,
      { value: 1 }
    ) as THREE.ShaderMaterial

    const patternLength = material.uniforms.patternLength.value as number
    const solidAtZoom1 = (patternLength * 1 * 1) / 1.5 < 1.0
    const solidAtZoomFit = (patternLength * 1 * 9.3) / 1.5 < 1.0

    expect(solidAtZoom1).toBe(true)
    expect(solidAtZoomFit).toBe(false)
  })
})
