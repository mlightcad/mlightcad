import { AcGeBox2d } from '@mlightcad/data-model'

import { acPdfLineWeightMmToUserSpace } from '../src/AcPdfLineWeight'
import { PDF_POINTS_PER_MM } from '../src/AcPdfUnits'
import { computeFitToLayoutPaper } from '../src/pdf/AcPdfPageLayout'

describe('model-space absolute lineweights on Fit-to-paper', () => {
  it('keeps 2.11 mm strokes at 2.11 mm on Letter for an inch-sized chart', () => {
    // lineweights.dwg model extents ≈ Letter in inches; Fit onto Letter.
    const bbox = new AcGeBox2d()
    bbox.expandByPoint({ x: 0, y: 0 })
    bbox.expandByPoint({ x: 8, y: 10.5 })
    const layout = computeFitToLayoutPaper(bbox, {
      widthMm: 215.9,
      heightMm: 279.4,
      paperUnits: 'inch',
      rotation: 0
    })
    const user = acPdfLineWeightMmToUserSpace(2.11, layout.scale)
    expect(user * layout.scale).toBeCloseTo(2.11 * PDF_POINTS_PER_MM, 5)
    // Must not leave raw millimetres as user-space width (that regenerates
    // the round-cap blobs when the CTM scale is tens of points per DU).
    expect(user).toBeLessThan(0.2)
    expect(user * layout.scale).toBeLessThan(10)
  })
})
