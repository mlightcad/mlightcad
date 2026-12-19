import {
  AcCmColor,
  AcCmTransparency,
  AcCmTransparencyMethod,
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

  it('renders path tags with attributes', () => {
    const tag = AcSvgStyleUtil.tag('path', { d: 'M0,0 L1,1', stroke: '#000' })
    expect(tag).toContain('d="M0,0 L1,1"')
    expect(tag).toContain('stroke="#000"')
  })
})
