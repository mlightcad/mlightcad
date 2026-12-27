import {
  AcCmColor,
  AcCmTransparency,
  AcCmTransparencyMethod,
  type AcGiLineTypePatternElement,
  AcGiLineWeight,
  AcGiSubEntityTraits
} from '@mlightcad/data-model'
import { AcSvgStyleContext, AcSvgStyleUtil } from '../src/AcSvgStyleUtil'

function createTraits(
  overrides: Partial<AcGiSubEntityTraits> = {}
): AcGiSubEntityTraits {
  return {
    color: (() => {
      const c = new AcCmColor()
      c.setRGB(255, 0, 0)
      return c
    })(),
    lineType: {
      type: 'ByLayer',
      name: 'Continuous',
      standardFlag: 0,
      description: 'Solid line',
      totalPatternLength: 0
    },
    lineTypeScale: 1,
    lineWeight: AcGiLineWeight.LineWeight013,
    fillType: {
      solidFill: true,
      patternAngle: 0,
      definitionLines: []
    },
    transparency: new AcCmTransparency(),
    thickness: 0,
    layer: '0',
    drawOrder: 0,
    ...overrides
  }
}

const ctx: AcSvgStyleContext = {
  ltscale: 1,
  celtscale: 2,
  backgroundColor: 0xffffff,
  foregroundColor: 0x000000,
  showLineWeight: false
}

describe('AcSvgStyleUtil', () => {
  it('converts rgb to hex', () => {
    expect(AcSvgStyleUtil.rgbToHex(0xff8040)).toBe('#ff8040')
  })

  it('applies entity stroke colour from traits', () => {
    const attrs = AcSvgStyleUtil.strokeAttributes(createTraits(), ctx)
    expect(attrs.stroke).toBe('#ff0000')
    expect(attrs.fill).toBe('none')
  })

  it('uses foreground colour for ACI 7 linework', () => {
    const attrs = AcSvgStyleUtil.strokeAttributes(
      createTraits({
        color: new AcCmColor().setForeground()
      }),
      ctx
    )
    expect(attrs.stroke).toBe('#000000')
  })

  it('uses background colour for ACI 7 solid hatch fills', () => {
    const attrs = AcSvgStyleUtil.fillAttributes(
      createTraits({
        color: new AcCmColor().setForeground(),
        drawOrder: -1,
        fillType: {
          solidFill: true,
          patternAngle: 0,
          definitionLines: []
        }
      }),
      ctx
    )
    expect(attrs.fill).toBe('#ffffff')
  })

  it('uses non-scaling hairline when showLineWeight is false', () => {
    const attrs = AcSvgStyleUtil.strokeAttributes(createTraits(), ctx)
    expect(attrs['stroke-width']).toBe('1')
    expect(attrs['vector-effect']).toBe('non-scaling-stroke')
  })

  it('applies stroke-width when showLineWeight is true', () => {
    const attrs = AcSvgStyleUtil.strokeAttributes(createTraits(), {
      ...ctx,
      showLineWeight: true
    })
    expect(attrs['stroke-width']).toBe('0.13')
    expect(attrs['vector-effect']).toBeUndefined()
  })

  it('resolves DEFAULT lineweight to LWDEFAULT 0.25 mm', () => {
    const attrs = AcSvgStyleUtil.strokeAttributes(
      createTraits({ lineWeight: AcGiLineWeight.ByLineWeightDefault }),
      { ...ctx, showLineWeight: true }
    )
    expect(attrs['stroke-width']).toBe('0.25')
  })

  it('resolves ByLayer lineweight through the layer table', () => {
    const database = {
      tables: {
        layerTable: {
          getAt: (name: string) =>
            name === '0'
              ? { lineWeight: AcGiLineWeight.LineWeight100 }
              : undefined
        }
      }
    } as AcSvgStyleContext['database']
    const attrs = AcSvgStyleUtil.strokeAttributes(
      createTraits({ lineWeight: AcGiLineWeight.ByLayer, layer: '0' }),
      { ...ctx, showLineWeight: true, database }
    )
    expect(attrs['stroke-width']).toBe('1')
  })

  it('ignores ByLayer transparency alpha so dimension linework stays visible', () => {
    const transparency = new AcCmTransparency()
    ;(transparency as unknown as { _alpha: number })._alpha = 0
    const attrs = AcSvgStyleUtil.strokeAttributes(
      createTraits({ transparency }),
      ctx
    )
    expect(transparency.isByAlpha).toBe(false)
    expect(attrs['stroke-opacity']).toBeUndefined()
  })

  it('ignores ByAlpha clear (alpha 0) so dimension lines and arrows stay visible', () => {
    const transparency = new AcCmTransparency()
    transparency.method = AcCmTransparencyMethod.ByAlpha
    transparency.alpha = 0
    const stroke = AcSvgStyleUtil.strokeAttributes(
      createTraits({ transparency }),
      ctx
    )
    const fill = AcSvgStyleUtil.fillAttributes(
      createTraits({ transparency }),
      ctx
    )
    expect(transparency.isByAlpha).toBe(true)
    expect(stroke['stroke-opacity']).toBeUndefined()
    expect(fill['fill-opacity']).toBeUndefined()
  })

  it('maps ByAlpha transparency alpha 0-255 to SVG opacity 0-1', () => {
    const transparency = new AcCmTransparency()
    transparency.method = AcCmTransparencyMethod.ByAlpha
    transparency.alpha = 128
    const attrs = AcSvgStyleUtil.fillAttributes(
      createTraits({ transparency }),
      ctx
    )
    expect(transparency.isByAlpha).toBe(true)
    expect(Number(attrs['fill-opacity'])).toBeCloseTo(128 / 255, 5)
  })

  it('builds stroke-dasharray from linetype pattern', () => {
    const attrs = AcSvgStyleUtil.strokeAttributes(
      createTraits({
        lineType: {
          type: 'ByLayer',
          name: 'Dashed',
          standardFlag: 0,
          description: 'Dash',
          totalPatternLength: 10,
          pattern: [
            { elementLength: 5, elementTypeFlag: 0 },
            { elementLength: -3, elementTypeFlag: 0 }
          ]
        }
      }),
      ctx
    )
    expect(attrs['stroke-dasharray']).toBe('10 6')
  })

  it('maps AutoCAD zero-length dots to a short dasharray mark, not 0.5*scale', () => {
    const attrs = AcSvgStyleUtil.strokeAttributes(
      createTraits({
        lineType: {
          type: 'ByLayer',
          name: 'DOT',
          standardFlag: 0,
          description: 'Dot',
          totalPatternLength: 6.35,
          pattern: [
            { elementLength: 0, elementTypeFlag: 0 },
            { elementLength: -6.35, elementTypeFlag: 0 }
          ]
        }
      }),
      ctx
    )
    // ctx.celtscale is 2 → gap scales to 12.7; paint length stays 0.005.
    expect(attrs['stroke-dasharray']).toBe('0.005 12.7')
  })

  describe('stroke-dasharray', () => {
    /** A length alone is a plain dash, gap or dot. */
    type Element =
      | number
      | [length: number, more: Partial<AcGiLineTypePatternElement>]
    const text = { elementTypeFlag: 2, text: 'GAS' }
    const shape = { elementTypeFlag: 4, shapeNumber: 132 }
    const dashedTraits = (elements: Element[], lineTypeScale: number) =>
      createTraits({
        lineTypeScale,
        lineType: {
          type: 'ByLayer',
          name: 'TEST',
          standardFlag: 0,
          description: '',
          totalPatternLength: 0,
          pattern: elements.map(element => {
            const [elementLength, more] =
              typeof element === 'number' ? [element, {}] : element
            return { elementLength, elementTypeFlag: 0, ...more }
          })
        }
      })
    const strokeAttributes = (elements: Element[], lineTypeScale = 0.5) =>
      AcSvgStyleUtil.strokeAttributes(
        dashedTraits(elements, lineTypeScale),
        ctx
      )

    it.each<[string, Element[], string]>([
      ['alternating', [2, -1], '2 1'],
      ['alternating, four lengths', [4, -1, 2, -1], '4 1 2 1'],
      ['dash at both ends', [2, -1, 0.5], '2 1 0.5 0'],
      ['two dashes in a row', [1, 2, -1], '3 1'],
      ['two gaps in a row', [2, -1, -3], '2 4'],
      ['very short dash', [0.004, -1], '0.004 1'],
      ['dot between gaps', [2, -1, 0, -1], '2 1 0.005 1'],
      ['dot next to a dash', [2, 0, -1], '2.005 1'],
      ['dot first', [0, -1, 2], '0.005 1 2 0'],
      ['dot last', [2, -1, 0], '2 1 0.005 0'],
      ['text, as in GAS_LINE', [2, [-1, text], -3], '2 4'],
      ['shape, as in FENCELINE1', [1, [-2, shape], -2, 4], '1 4 4 0'],
      ['shape on a positive length, as in TRACKS', [2, [1, shape]], '2 1'],
      ['text on a zero length', [2, -1, [0, text], -1], '2 2'],
      [
        'text and shape number swapped',
        [2, [0, { shapeNumber: 2, text: 'GAS' }], -3],
        '2 3'
      ],
      [
        'flag and shape number swapped',
        [2, [1, { elementTypeFlag: 129, shapeNumber: 4 }]],
        '2 1'
      ]
    ])('keeps dashes and gaps apart: %s', (_, elements, expected) => {
      const attrs = strokeAttributes(elements)
      expect(attrs['stroke-dasharray']).toBe(expected)
      expect(attrs).not.toHaveProperty('stroke-dashoffset')
    })

    // LibreDWG sets these flags on dashes that have neither a text nor a shape.
    it.each<[string, Element[], string]>([
      [
        'BORDER2',
        [
          [0.25, { elementTypeFlag: 10, shapeNumber: 0, text: '' }],
          [-0.125, { elementTypeFlag: 10, shapeNumber: 1, text: '' }],
          [0, { elementTypeFlag: 10, shapeNumber: 4, text: '' }],
          [-0.125, { elementTypeFlag: 10, shapeNumber: 5, text: '' }]
        ],
        '0.25 0.125 0.005 0.125'
      ],
      [
        'DASHDOTX2',
        [
          [0.5, { elementTypeFlag: 4, shapeNumber: 0 }],
          [-0.25, { elementTypeFlag: 4, shapeNumber: 0 }]
        ],
        '0.5 0.25'
      ]
    ])('ignores stray flags: %s', (_, elements, expected) => {
      expect(strokeAttributes(elements)['stroke-dasharray']).toBe(expected)
    })

    it('hides a line with gaps only that have stray flags', () => {
      const gap: Element = [-1, { elementTypeFlag: 10, text: '' }]

      expect(AcSvgStyleUtil.isHiddenLine(dashedTraits([gap], 1), ctx)).toBe(
        true
      )
    })

    it.each<[string, Element[], string, string]>([
      ['gap first', [-1, 2], '2 1', '2'],
      ['two gaps first', [-1, -2, 4], '4 3', '4'],
      ['gap at both ends', [-1, 2, -3], '2 4', '5'],
      ['gap first, two dashes', [-1, 2, -4, 3], '2 4 3 1', '9']
    ])('starts with the gap: %s', (_, elements, dasharray, dashoffset) => {
      expect(strokeAttributes(elements)).toMatchObject({
        'stroke-dasharray': dasharray,
        'stroke-dashoffset': dashoffset
      })
    })

    it.each<[string, Element[], number]>([
      ['one dash', [2], 0.5],
      ['only dashes', [2, 1], 0.5],
      ['only gaps, one with a text', [[-2, text], -1], 0.5],
      ['only dots', [0, 0], 0.5],
      ['zero scale', [2, -1], 0],
      ['only gaps, zero scale', [-2, -1], 0],
      ['only gaps, invalid scale', [-2], NaN],
      ['only gaps, infinite length', [-Infinity], 0.5],
      ['zero scale with a dot', [0, -1], 0],
      ['invalid scale', [2, -1], NaN],
      ['invalid length', [2, NaN, -1], 0.5],
      ['infinite length', [2, -Infinity], 0.5]
    ])('draws a solid line: %s', (_, elements, scale) => {
      expect(strokeAttributes(elements, scale)).not.toHaveProperty(
        'stroke-dasharray'
      )
      expect(
        AcSvgStyleUtil.isHiddenLine(dashedTraits(elements, scale), ctx)
      ).toBe(false)
    })

    it.each<[string, Element[], boolean]>([
      ['one gap', [-2], true],
      ['two gaps', [-2, -1], true],
      ['gap and dash', [-2, 1], false],
      ['gap and dot', [-2, 0], false],
      ['no pattern', [], false]
    ])('hides a line with gaps only: %s', (_, elements, hidden) => {
      expect(AcSvgStyleUtil.isHiddenLine(dashedTraits(elements, 1), ctx)).toBe(
        hidden
      )
    })

    it.each(['ltscale', 'celtscale'])('uses %s to hide a line', name => {
      const traits = dashedTraits([-2], 1)

      expect(AcSvgStyleUtil.isHiddenLine(traits, { ...ctx, [name]: 0 })).toBe(
        false
      )
    })
  })

  it('renders path tags with attributes', () => {
    const tag = AcSvgStyleUtil.tag('path', { d: 'M0,0 L1,1', stroke: '#000' })
    expect(tag).toContain('d="M0,0 L1,1"')
    expect(tag).toContain('stroke="#000"')
  })
})
