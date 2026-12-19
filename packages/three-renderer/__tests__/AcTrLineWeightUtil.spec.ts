import { AcGiLineWeight } from '@mlightcad/data-model'

import {
  ACTR_LWDEFAULT_HUNDREDTHS_MM,
  actrLineWeightMmToPaperSpacePixels,
  actrLineWeightToModelSpacePixels,
  actrResolveLineWeightMm
} from '../src/style/AcTrLineWeightUtil'

describe('AcTrLineWeightUtil', () => {
  it('maps AutoCAD default model-space display pixels', () => {
    expect(actrLineWeightToModelSpacePixels(AcGiLineWeight.LineWeight000)).toBe(
      1
    )
    expect(actrLineWeightToModelSpacePixels(AcGiLineWeight.LineWeight025)).toBe(
      1
    )
    expect(actrLineWeightToModelSpacePixels(AcGiLineWeight.LineWeight050)).toBe(
      2
    )
    expect(actrLineWeightToModelSpacePixels(AcGiLineWeight.LineWeight100)).toBe(
      7
    )
    expect(actrLineWeightToModelSpacePixels(AcGiLineWeight.LineWeight211)).toBe(
      14
    )
  })

  it('resolves DEFAULT to LWDEFAULT 0.25 mm', () => {
    expect(
      actrResolveLineWeightMm(AcGiLineWeight.ByLineWeightDefault)
    ).toBeCloseTo(0.25, 5)
    expect(ACTR_LWDEFAULT_HUNDREDTHS_MM).toBe(AcGiLineWeight.LineWeight025)
  })

  it('resolves ByLayer through the layer override', () => {
    expect(
      actrResolveLineWeightMm(AcGiLineWeight.ByLayer, {
        layerWeight: AcGiLineWeight.LineWeight100
      })
    ).toBeCloseTo(1, 5)
  })

  it('scales paper-space pixels with zoom (pixels per drawing unit)', () => {
    // 0.25 mm on inch paper = 0.25/25.4 DU; at 254 px/DU → 2.5 px
    expect(
      actrLineWeightMmToPaperSpacePixels(0.25, 25.4, 254)
    ).toBeCloseTo(2.5, 5)
  })
})
