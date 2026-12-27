import {
  AcCmColor,
  AcGiLineWeight,
  AcGiSubEntityTraits
} from '@mlightcad/data-model'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'

import { applyPaperSpaceLineWeightDisplay } from '../src/style/AcTrLineMaterialManager'
import { getMaterialMetadata } from '../src/style/AcTrMaterialMetadata'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util'

const DEFAULT = AcGiLineWeight.ByLineWeightDefault
const { LineWeight000, LineWeight025, LineWeight050, LineWeight100 } =
  AcGiLineWeight

type LayerStyle = { weight: AcGiLineWeight; dashed?: boolean }

function layerTraits({ weight, dashed }: LayerStyle) {
  const color = new AcCmColor()
  color.colorIndex = 5
  return {
    color,
    lineWeight: weight,
    lineType: {
      ...AcTrSubEntityTraitsUtil.createDefaultTraits().lineType,
      name: dashed ? 'DASHED' : 'Continuous',
      pattern: dashed
        ? [
            { elementLength: 2, elementTypeFlag: 0 },
            { elementLength: -1, elementTypeFlag: 0 }
          ]
        : undefined
    }
  } as Partial<AcGiSubEntityTraits>
}

/** Everything a line shows, except its color. */
function look(material: THREE.Material) {
  if (material instanceof LineMaterial) {
    return `${material.dashed ? 'fat dashed' : 'fat'} ${material.linewidth}`
  }
  if (material instanceof THREE.ShaderMaterial) {
    return 'thin dashed'
  }
  expect(material).toBeInstanceOf(THREE.LineBasicMaterial)
  return 'thin'
}

describe('replacing the material of an existing line', () => {
  let styles: AcTrStyleManager

  beforeEach(() => {
    styles = new AcTrStyleManager()
    styles.showLineWeight = true
  })

  /** Material of a line whose traits all come from its layer. */
  function byLayerMaterial(layer: string, style: LayerStyle) {
    const material = styles.getLineMaterial({
      ...AcTrSubEntityTraitsUtil.createDefaultTraits(),
      ...layerTraits(style),
      layer
    })
    Object.assign(getMaterialMetadata(material), {
      isByLayerColor: true,
      isByLayerLineType: true,
      isByLayerLineWeight: true
    })
    return material
  }

  const thin = { weight: DEFAULT }
  const fat = { weight: LineWeight050 }
  const thinDashed = { weight: DEFAULT, dashed: true }

  const cases: Array<[string, LayerStyle, string, LayerStyle, string]> = [
    ['thin', thin, '0.50', fat, 'thin'],
    ['thin', thin, '0.00', { weight: LineWeight000 }, 'thin'],
    ['thin', thin, 'dashed', thinDashed, 'thin dashed'],
    ['thin dashed', thinDashed, '0.50', fat, 'thin'],
    ['fat', fat, 'default', thin, 'fat 1'],
    ['fat', fat, '0.00', { weight: LineWeight000 }, 'fat 1'],
    ['fat', fat, '1.00', { weight: LineWeight100 }, 'fat 7'],
    ['fat', fat, 'dashed', thinDashed, 'fat dashed 1'],
    [
      'fat',
      fat,
      'dashed 1.00',
      { weight: LineWeight100, dashed: true },
      'fat dashed 7'
    ]
  ]

  it.each(cases)(
    'puts a %s line on an INSERT layer: %4$s',
    (_from, from, _to, to, expected) => {
      const bound = styles.getLayerBoundMaterial(
        byLayerMaterial('0', from),
        'WALL',
        layerTraits(to)
      )
      expect(look(bound)).toBe(expected)
      expect(getMaterialMetadata(bound).layer).toBe('WALL')
    }
  )

  it.each(cases)(
    'edits the layer of a %s line: %4$s',
    (_from, from, _to, to, expected) => {
      const material = byLayerMaterial('WALL', from)
      const updated = styles.updateLayerMaterial('WALL', layerTraits(to))
      expect(look(updated[material.id])).toBe(expected)
    }
  )

  it.each([
    [thin, thinDashed, 'thin'],
    [thinDashed, thin, 'fat 1'],
    [thinDashed, fat, 'fat 2']
  ])('fits the geometry without the dash shader: %#', (from, to, expected) => {
    styles.options.linePatternShaderBroken = true
    const material = byLayerMaterial('0', from)
    expect(
      look(styles.getLayerBoundMaterial(material, 'WALL', layerTraits(to)))
    ).toBe(expected)
  })

  it('gets the weight and linetype back after several edits', () => {
    const edit = (material: THREE.Material, style: LayerStyle) =>
      styles.updateLayerMaterial('WALL', layerTraits(style))[material.id]
    let material = byLayerMaterial('WALL', fat)
    material = edit(material, thin)
    material = edit(material, thinDashed)
    expect(look(material)).toBe('fat dashed 1')
    material = edit(material, { weight: LineWeight100 })
    expect(look(material)).toBe('fat 7')
  })

  it('keeps fat lines fat while line weights are off', () => {
    const material = byLayerMaterial('WALL', fat)
    styles.showLineWeight = false
    const updated = styles.updateLayerMaterial(
      'WALL',
      layerTraits({ weight: LineWeight100 })
    )[material.id]
    expect(look(updated)).toBe('fat 1')
    styles.showLineWeight = true
    expect(look(updated)).toBe('fat 7')
  })

  it('leaves new lines on the layer as they were', () => {
    styles.getLayerBoundMaterial(
      byLayerMaterial('0', thin),
      'WALL',
      layerTraits(fat)
    )
    styles.getLayerBoundMaterial(
      byLayerMaterial('0', fat),
      'WALL',
      layerTraits(thin)
    )
    expect(look(byLayerMaterial('WALL', fat))).toBe('fat 2')
    expect(look(byLayerMaterial('WALL', thin))).toBe('thin')
  })

  it('keeps a hairline on fat geometry one pixel wide in paper space', () => {
    const rebind = (weight: AcGiLineWeight) => {
      const bound = styles.getLayerBoundMaterial(
        byLayerMaterial('0', fat),
        'WALL',
        layerTraits({ weight })
      ) as LineMaterial
      applyPaperSpaceLineWeightDisplay(bound, 40, 1, true)
      return bound.linewidth
    }
    expect(rebind(LineWeight025)).toBe(10)
    expect(rebind(DEFAULT)).toBe(1)
    expect(rebind(LineWeight000)).toBe(1)
  })

  it('keeps a dashed hairline on fat geometry one pixel wide in paper space', () => {
    const rebind = (weight: AcGiLineWeight) => {
      const bound = styles.getLayerBoundMaterial(
        byLayerMaterial('0', fat),
        'WALL',
        layerTraits({ weight, dashed: true })
      ) as LineMaterial
      expect(look(bound)).toMatch(/^fat dashed/)
      applyPaperSpaceLineWeightDisplay(bound, 40, 1, true)
      return bound.linewidth
    }
    expect(rebind(LineWeight025)).toBe(10)
    expect(rebind(DEFAULT)).toBe(1)
    expect(rebind(LineWeight000)).toBe(1)
  })

  it('does not mix up thin and fat dashed lines of one layer', () => {
    const dashed = layerTraits({ weight: LineWeight050, dashed: true })
    const rebind = (from: LayerStyle) =>
      styles.getLayerBoundMaterial(byLayerMaterial('0', from), 'WALL', dashed)
    expect(look(rebind(thin))).toBe('thin dashed')
    expect(look(rebind(fat))).toBe('fat dashed 2')
    expect(look(rebind(thin))).toBe('thin dashed')
  })

  it('keeps the colors of fat lines apart while line weights are off', () => {
    const colors = [1, 3].map(colorIndex => {
      const color = new AcCmColor()
      color.colorIndex = colorIndex
      return color
    })
    const materials = colors.map(color =>
      styles.getLineMaterial({
        ...AcTrSubEntityTraitsUtil.createDefaultTraits(),
        ...layerTraits(fat),
        layer: '0',
        color
      })
    )
    styles.showLineWeight = false
    const bound = materials.map(
      material =>
        styles.getLayerBoundMaterial(
          material,
          'WALL',
          layerTraits(fat)
        ) as LineMaterial
    )
    expect(bound.map(material => material.color.getHex())).toEqual(
      colors.map(color => color.RGB)
    )
  })

  it('keeps the color of a thin line in its vertices', () => {
    const bound = styles.getLayerBoundMaterial(
      byLayerMaterial('0', thin),
      'WALL',
      layerTraits(fat)
    )
    expect(getMaterialMetadata(bound).usesVertexColors).toBe(true)
  })
})
