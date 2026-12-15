import * as THREE from 'three'

import { AcTrLinePatternShaders } from '../src/style/AcTrLinePatternShaders'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util'

/**
 * AutoCAD DOT: a zero-length pen-down mark, then a gap.
 */
function makeDotTraits(gap = -6.35, lineTypeScale = 1) {
  const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
  traits.lineType = {
    ...traits.lineType,
    name: 'DOT',
    pattern: [
      { elementLength: 0, elementTypeFlag: 0 },
      { elementLength: gap, elementTypeFlag: 0 }
    ]
  }
  traits.lineTypeScale = lineTypeScale
  return traits
}

/**
 * AutoCAD DIVIDE: dash, gap, dot, gap, dot, gap.
 */
function makeDivideTraits(lineTypeScale = 1) {
  const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
  traits.lineType = {
    ...traits.lineType,
    name: 'DIVIDE',
    pattern: [
      { elementLength: 0.5, elementTypeFlag: 0 },
      { elementLength: -0.25, elementTypeFlag: 0 },
      { elementLength: 0, elementTypeFlag: 0 },
      { elementLength: -0.25, elementTypeFlag: 0 },
      { elementLength: 0, elementTypeFlag: 0 },
      { elementLength: -0.25, elementTypeFlag: 0 }
    ]
  }
  traits.lineTypeScale = lineTypeScale
  return traits
}

describe('line-pattern AutoCAD dots (elementLength 0)', () => {
  it('keeps zero-length dots in the pattern bag without inflating period (#728 line)', () => {
    const styleManager = new AcTrStyleManager()
    const material = styleManager.getLineMaterial(
      makeDotTraits()
    ) as THREE.ShaderMaterial

    expect(material).toBeInstanceOf(THREE.ShaderMaterial)
    expect(material.uniforms.pattern.value).toEqual([0, -6.35])
    // Period is only the gap — a dot consumes no along-line distance.
    expect(material.uniforms.patternLength.value).toBeCloseTo(6.35)
  })

  it('preserves DIVIDE dots as zeros between dash/gap segments', () => {
    const material = AcTrLinePatternShaders.createLineShaderMaterial(
      makeDivideTraits().lineType.pattern!,
      0xffffff,
      1,
      1,
      { value: 1 }
    ) as THREE.ShaderMaterial

    expect(material.uniforms.pattern.value).toEqual([
      0.5, -0.25, 0, -0.25, 0, -0.25
    ])
    expect(material.uniforms.patternLength.value).toBeCloseTo(1.25)
  })

  it('shader source treats zero-length entries as dots with a pixel hit window', () => {
    const material = AcTrLinePatternShaders.createLineShaderMaterial(
      makeDotTraits().lineType.pattern!,
      0xffffff,
      1,
      1,
      { value: 10 }
    ) as THREE.ShaderMaterial

    expect(material.fragmentShader).toContain('isDot')
    expect(material.fragmentShader).toContain('pixelSize')
    // Must not bake the old fixed 0.5 world dash into the uniform bag.
    expect(material.uniforms.pattern.value[0]).toBe(0)
  })
})
