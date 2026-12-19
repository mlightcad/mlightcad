import { AcGiLineWeight } from '@mlightcad/data-model'

import {
  acPdfLineWeightMmToUserSpace,
  acPdfResolveLineWeightMm
} from '../src/AcPdfLineWeight'
import { PDF_POINTS_PER_MM } from '../src/AcPdfUnits'

describe('AcPdfLineWeight', () => {
  it('resolves concrete millimetres independent of INSUNITS', () => {
    expect(acPdfResolveLineWeightMm(AcGiLineWeight.LineWeight013)).toBeCloseTo(
      0.13,
      5
    )
    expect(
      acPdfResolveLineWeightMm(AcGiLineWeight.ByLineWeightDefault)
    ).toBeCloseTo(0.25, 5)
  })

  it('keeps absolute mm on paper for inch layout CTM (scale=72)', () => {
    // lineweights.dwg Letter layout: 1 DU = 1 inch → page scale 72.
    // 2.11 mm must plot as 2.11 mm, not 2.11 inches.
    const user = acPdfLineWeightMmToUserSpace(2.11, 72)
    expect(user * 72).toBeCloseTo(2.11 * PDF_POINTS_PER_MM, 5)
    expect(user).toBeCloseTo(2.11 / 25.4, 5)
  })

  it('keeps absolute mm when fit shrinks the page scale', () => {
    const natural = 72
    const fitted = 36
    const userNatural = acPdfLineWeightMmToUserSpace(0.5, natural)
    const userFitted = acPdfLineWeightMmToUserSpace(0.5, fitted)
    expect(userNatural * natural).toBeCloseTo(userFitted * fitted, 5)
    expect(userNatural * natural).toBeCloseTo(0.5 * PDF_POINTS_PER_MM, 5)
  })
})
