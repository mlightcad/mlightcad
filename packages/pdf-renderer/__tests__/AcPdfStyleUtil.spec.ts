import {
  AcCmColor,
  AcCmTransparency,
  AcCmTransparencyMethod,
  AcGiLineWeight,
  AcGiSubEntityTraits
} from '@mlightcad/data-model'

import { AC_PDF_LINETYPE_DOT_LENGTH } from '../src/linetype/AcPdfLineTypeStroker'
import {
  AcPdfStyleContext,
  AcPdfStyleUtil
} from '../src/renderer/AcPdfStyleUtil'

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

const ctx: AcPdfStyleContext = {
  ltscale: 1,
  celtscale: 2,
  backgroundColor: 0xffffff,
  foregroundColor: 0x000000,
  showLineWeight: false,
  insunits: 4
}

describe('AcPdfStyleUtil', () => {
  it('applies entity stroke colour from traits', () => {
    const style = AcPdfStyleUtil.strokeStyle(createTraits(), ctx)
    expect(style.rgb).toEqual({ r: 1, g: 0, b: 0 })
    expect(style.lineWidth).toBe(0)
    expect(style.exactWidth).toBe(true)
  })

  it('maps AutoCAD zero-length dots to a short dash-array mark, not 0.5*scale', () => {
    const traits = createTraits()
    traits.lineType = {
      ...traits.lineType,
      name: 'DOT',
      description: 'Dot',
      totalPatternLength: 6.35,
      pattern: [
        { elementLength: 0, elementTypeFlag: 0 },
        { elementLength: -6.35, elementTypeFlag: 0 }
      ]
    }
    const style = AcPdfStyleUtil.strokeStyle(traits, ctx)
    // ctx.celtscale is 2 → gap scales to 12.7
    expect(style.dashArray).toEqual([AC_PDF_LINETYPE_DOT_LENGTH, 6.35 * 2])
  })

  describe('dash array', () => {
    const DOT = AC_PDF_LINETYPE_DOT_LENGTH
    const dashedTraits = (lengths: number[], lineTypeScale: number) => {
      const traits = createTraits({ lineTypeScale })
      traits.lineType = {
        ...traits.lineType,
        pattern: lengths.map(elementLength => ({
          elementLength,
          elementTypeFlag: 0
        }))
      }
      return traits
    }
    const dashStyle = (lengths: number[], lineTypeScale = 0.5) =>
      AcPdfStyleUtil.strokeStyle(dashedTraits(lengths, lineTypeScale), ctx)

    it.each([
      ['alternating', [2, -1], [2, 1]],
      ['alternating, four lengths', [4, -1, 2, -1], [4, 1, 2, 1]],
      ['dash at both ends', [2, -1, 0.5], [2, 1, 0.5, 0]],
      ['two dashes in a row', [1, 2, -1], [3, 1]],
      ['two gaps in a row', [2, -1, -3], [2, 4]],
      ['very short dash', [0.004, -1], [0.004, 1]],
      ['dot between gaps', [2, -1, 0, -1], [2, 1, DOT, 1]],
      ['dot next to a dash', [2, 0, -1], [2 + DOT, 1]],
      ['dot first', [0, -1, 2], [DOT, 1, 2, 0]],
      ['dot last', [2, -1, 0], [2, 1, DOT, 0]]
    ])('keeps dashes and gaps apart: %s', (_, lengths, expected) => {
      const { dashArray, dashPhase } = dashStyle(lengths)
      expect(dashArray).toEqual(expected)
      expect(dashPhase ?? 0).toBe(0)
    })

    it.each([
      ['gap first', [-1, 2], [2, 1], 2],
      ['two gaps first', [-1, -2, 4], [4, 3], 4],
      ['gap at both ends', [-1, 2, -3], [2, 4], 5],
      ['gap first, two dashes', [-1, 2, -4, 3], [2, 4, 3, 1], 9]
    ])('starts with the gap: %s', (_, lengths, expected, gapStart) => {
      const { dashArray, dashPhase } = dashStyle(lengths)
      expect(dashArray).toEqual(expected)
      // Inside the gap, so that no trace of the dash before it is painted.
      expect(dashPhase).toBeGreaterThan(gapStart + 1e-4)
      expect(dashPhase).toBeLessThan(gapStart + 1e-2)
    })

    it.each([
      ['one dash', [2], 0.5],
      ['only dashes', [2, 1], 0.5],
      ['only dots', [0, 0], 0.5],
      ['zero scale', [2, -1], 0],
      ['only gaps, zero scale', [-2, -1], 0],
      ['only gaps, invalid scale', [-2], NaN],
      ['only gaps, infinite length', [-Infinity], 0.5],
      ['zero scale with a dot', [0, -1], 0],
      ['invalid scale', [2, -1], NaN],
      ['invalid length', [2, NaN, -1], 0.5],
      ['infinite length', [2, -Infinity], 0.5]
    ])('draws a solid line: %s', (_, lengths, scale) => {
      expect(dashStyle(lengths, scale).dashArray).toBeUndefined()
      expect(
        AcPdfStyleUtil.isHiddenLine(dashedTraits(lengths, scale), ctx)
      ).toBe(false)
    })

    it.each([
      ['one gap', [-2], true],
      ['two gaps', [-2, -1], true],
      ['gap and dash', [-2, 1], false],
      ['gap and dot', [-2, 0], false],
      ['no pattern', [], false]
    ])('hides a line with gaps only: %s', (_, lengths, hidden) => {
      expect(AcPdfStyleUtil.isHiddenLine(dashedTraits(lengths, 1), ctx)).toBe(
        hidden
      )
    })

    it.each(['ltscale', 'celtscale'])('uses %s to hide a line', name => {
      const traits = dashedTraits([-2], 1)

      expect(AcPdfStyleUtil.isHiddenLine(traits, { ...ctx, [name]: 0 })).toBe(
        false
      )
    })

    it('does not hide a line whose gap has a text', () => {
      const traits = dashedTraits([-2, -1], 1)
      traits.lineType.pattern![0].elementTypeFlag = 2
      traits.lineType.pattern![0].text = 'GAS'

      expect(AcPdfStyleUtil.isHiddenLine(traits, ctx)).toBe(false)
    })

    it('hides a line with gaps only that have stray flags', () => {
      const traits = dashedTraits([-2], 1)
      traits.lineType.pattern![0].elementTypeFlag = 10
      traits.lineType.pattern![0].shapeNumber = 1
      traits.lineType.pattern![0].text = ''

      expect(AcPdfStyleUtil.isHiddenLine(traits, ctx)).toBe(true)
    })
  })

  it('uses exactWidth hairline when showLineWeight is off so the page min floor is skipped', () => {
    const style = AcPdfStyleUtil.strokeStyle(createTraits(), {
      ...ctx,
      showLineWeight: false
    })
    expect(style.lineWidth).toBe(0)
    expect(style.exactWidth).toBe(true)
  })

  it('darkens true-colour white strokes on white paper', () => {
    const color = new AcCmColor()
    color.setRGB(255, 255, 255)
    const style = AcPdfStyleUtil.strokeStyle(createTraits({ color }), ctx)
    expect(style.rgb).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('uses foreground colour for ACI 7 linework', () => {
    const style = AcPdfStyleUtil.strokeStyle(
      createTraits({
        color: new AcCmColor().setForeground()
      }),
      ctx
    )
    expect(style.rgb).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('contrasts baked canvas-foreground white against white paper', () => {
    // Vector MTEXT colour groups often carry ACI 7 as 0xffffff from a dark
    // viewer canvas; without contrast those glyphs vanish on PDF paper.
    expect(AcPdfStyleUtil.contrastAgainstPaper(0xffffff, ctx)).toBe(0x000000)
    expect(AcPdfStyleUtil.contrastRgb({ r: 1, g: 1, b: 1 }, ctx)).toEqual({
      r: 0,
      g: 0,
      b: 0
    })
    // Layer green must stay green.
    expect(AcPdfStyleUtil.contrastAgainstPaper(0x00ff00, ctx)).toBe(0x00ff00)
  })

  it('keeps ACI 7 solid hatch fills visible on white paper', () => {
    const style = AcPdfStyleUtil.fillStyle(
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
    expect(style.rgb).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('stores absolute millimetres when plotting lineweights (Scale Lineweights off)', () => {
    const style = AcPdfStyleUtil.strokeStyle(createTraits(), {
      ...ctx,
      showLineWeight: true,
      insunits: 4
    })
    expect(style.lineWidth).toBeCloseTo(0.13, 5)
    expect(style.absoluteMm).toBe(true)
  })

  it('stores scaled drawing units when Scale Lineweights is on', () => {
    const style = AcPdfStyleUtil.strokeStyle(createTraits(), {
      ...ctx,
      showLineWeight: true,
      scaleLineweights: true,
      mmPerDrawingUnit: 25.4
    })
    expect(style.lineWidth).toBeCloseTo(0.13 / 25.4, 5)
    expect(style.absoluteMm).toBeUndefined()
  })

  it('resolves DEFAULT lineweight to LWDEFAULT 0.25 mm', () => {
    const style = AcPdfStyleUtil.strokeStyle(
      createTraits({ lineWeight: AcGiLineWeight.ByLineWeightDefault }),
      { ...ctx, showLineWeight: true }
    )
    expect(style.lineWidth).toBeCloseTo(0.25, 5)
    expect(style.absoluteMm).toBe(true)
  })

  it('ignores ByLayer transparency alpha (0-255 scale is not PDF opacity)', () => {
    const transparency = new AcCmTransparency()
    // Default method is ByLayer; some DWG entities store alpha 0 here.
    ;(transparency as unknown as { _alpha: number })._alpha = 0
    const style = AcPdfStyleUtil.strokeStyle(
      createTraits({ transparency }),
      ctx
    )
    expect(transparency.isByAlpha).toBe(false)
    expect(style.opacity).toBe(1)
  })

  it('ignores ByAlpha clear (alpha 0) so dimension linework stays visible', () => {
    const transparency = new AcCmTransparency()
    transparency.method = AcCmTransparencyMethod.ByAlpha
    transparency.alpha = 0
    const style = AcPdfStyleUtil.strokeStyle(
      createTraits({ transparency }),
      ctx
    )
    expect(transparency.isByAlpha).toBe(true)
    expect(style.opacity).toBe(1)
  })

  it('maps ByAlpha transparency alpha 0-255 to PDF opacity 0-1', () => {
    const transparency = new AcCmTransparency()
    transparency.method = AcCmTransparencyMethod.ByAlpha
    transparency.alpha = 128
    const style = AcPdfStyleUtil.fillStyle(createTraits({ transparency }), ctx)
    expect(transparency.isByAlpha).toBe(true)
    expect(style.opacity).toBeCloseTo(128 / 255, 5)
  })

  it('detects clear pick-only solid fills used by missing IMAGE frames', () => {
    const clear = new AcCmTransparency(0)
    expect(
      AcPdfStyleUtil.isClearPickOnlySolidFill(
        createTraits({ transparency: clear })
      )
    ).toBe(true)
    expect(
      AcPdfStyleUtil.isClearPickOnlySolidFill(
        createTraits({
          transparency: clear,
          isBackgroundFill: true
        })
      )
    ).toBe(false)
    const translucent = new AcCmTransparency(191)
    expect(
      AcPdfStyleUtil.isClearPickOnlySolidFill(
        createTraits({ transparency: translucent })
      )
    ).toBe(false)
  })

  it('omits dashArray for complex TEXT linetypes (including LibreDWG swap)', () => {
    const style = AcPdfStyleUtil.strokeStyle(
      createTraits({
        lineType: {
          type: 'ByLayer',
          name: 'VCP',
          standardFlag: 0,
          description: '6" VCP C700  - 6" VCP C700 -',
          totalPatternLength: 2.25,
          pattern: [
            { elementLength: 1.05, elementTypeFlag: 0 },
            {
              elementLength: -0.6,
              elementTypeFlag: 0,
              shapeNumber: 2,
              text: ' '
            },
            { elementLength: -0.6, elementTypeFlag: 0 }
          ]
        }
      }),
      ctx
    )
    expect(style.dashArray).toBeUndefined()
  })
})
