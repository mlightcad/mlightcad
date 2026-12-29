import { PDFDocument } from 'pdf-lib'

import { AcPdfContentWriter } from '../src/pdf/AcPdfContentWriter'
import {
  PDF_COORD_TOLERANCE_PT,
  pdfCoordinateDecimals
} from '../src/pdf/AcPdfPageLayout'
import type { AcPdfOp, AcPdfStrokeStyle } from '../src/renderer/AcPdfStyle'

const style: AcPdfStrokeStyle = {
  rgb: { r: 0, g: 0, b: 0 },
  opacity: 1,
  lineWidth: 1
}

type Stroke = {
  points: number[]
  closed?: boolean
  style?: AcPdfStrokeStyle
}

/** Page scale at which one step of the last decimal is the tolerance on paper. */
const scaleFor = (decimals = 2) => PDF_COORD_TOLERANCE_PT * 10 ** decimals

/** Page content for entities made of `entities`, one stroke list for each. */
async function content(
  entities: Stroke[][],
  coordinateDecimals?: number,
  pageScale = scaleFor(coordinateDecimals)
): Promise<string> {
  const doc = await PDFDocument.create()
  const writer = new AcPdfContentWriter(null, doc, {
    coordinateDecimals,
    pageScale
  })
  for (const strokes of entities) {
    writer.drawOps(
      strokes.map((stroke): AcPdfOp => ({ kind: 'stroke', style, ...stroke }))
    )
  }
  return Buffer.from(writer.buildBytes()).toString('latin1')
}

/** What is written between the style and the `S` of a single stroke. */
async function written(
  strokes: Stroke[],
  coordinateDecimals?: number,
  pageScale?: number
) {
  const text = await content([strokes], coordinateDecimals, pageScale)
  return text.slice(text.indexOf(' j\n') + 3, text.lastIndexOf('S\n'))
}

/** A dot at `at`: the origin goes there, then a line of `length` over itself. */
const dot = (at: string, length: string) =>
  `1 0 0 1 ${at} cm\n0 0 m ${length} 0 l 0 0 l ${length} 0 l\n`

describe('strokes that rounding turns into a point', () => {
  it('draws a lone linetype dot as a very short line', async () => {
    expect(await written([{ points: [1000, 2000, 1000.004, 2000] }], 2)).toBe(
      dot('1000 2000', '0.01')
    )
  })

  it('draws a dot along any direction, of any number of points', async () => {
    const expected = dot('7 9', '1')
    expect(await written([{ points: [7, 9, 7, 9.4] }], 0)).toBe(expected)
    expect(await written([{ points: [7, 9, 7, 9] }], 0)).toBe(expected)
    expect(await written([{ points: [6.6, 9.4, 7.4, 8.6] }], 0)).toBe(expected)
    expect(
      await written(
        [{ points: [7, 9, 7.2, 9, 7.2, 8.8, 7, 8.8], closed: true }],
        0
      )
    ).toBe(expected)
  })

  it('draws one dot for several strokes at the same place', async () => {
    const points = [7, 9, 7.1, 9]
    expect(await written([{ points }, { points }], 0)).toBe(dot('7 9', '1'))
  })

  it('ignores paths of a single point', async () => {
    expect(
      await written([{ points: [1, 1] }, { points: [7, 9, 7.1, 9] }], 0)
    ).toBe(dot('7 9', '1'))
    expect(
      await written([{ points: [7, 9, 7.1, 9] }, { points: [1, 1] }], 0)
    ).toBe(dot('7 9', '1'))
  })

  it('keeps the dot as short far from the origin', async () => {
    expect(
      await written(
        [{ points: [500000.12, -900000.5, 500000.121, -900000.5] }],
        2
      )
    ).toBe(dot('500000.12 -900000.5', '0.01'))
    expect(await written([{ points: [999999, 1, 999999, 1] }], 4)).toBe(
      dot('999999 1', '0.0001')
    )
  })

  it.each([
    [400000, '400000'],
    [-400000, '-400000'],
    [524288, '524288']
  ])('sees that numbers next to %p are the same float32', async (at, text) => {
    // Differs from `at` in the file, but not as float32.
    const near = at * (1 + 2 ** -26)
    expect(near.toFixed(4)).not.toBe(at.toFixed(4))
    expect(await written([{ points: [at, 1, near, 1] }], 4)).toBe(
      dot(`${text} 1`, '0.0001')
    )
    expect(await written([{ points: [1, at, 1, near] }], 4)).toBe(
      dot(`1 ${text}`, '0.0001')
    )
  })

  it('finds a float32 between two numbers', async () => {
    const points = [524287.99, 1, 524288.03, 1]
    expect(Math.fround(points[0])).toBe(Math.fround(points[2]))
    expect(await written([{ points }], 4)).toBe(dot('524287.99 1', '0.0001'))
  })

  it('needs no rounding to draw a line without length', async () => {
    expect(await written([{ points: [1.5, 2, 1.5, 2] }])).toBe(
      dot('1.5 2', '0.01')
    )
    expect(await written([{ points: [1.5, 2, 1.50001, 2] }])).toBe(
      '1.5 2 m 1.50001 2 l\n'
    )
  })

  // From a map 1e9 units wide to a part 1 unit wide.
  it.each([
    [1e-6, '10000'],
    [1e-5, '1000'],
    [-1e-5, '1000'],
    [0.004, '3'],
    [1, '0.01'],
    [72 / 25.4, '0.004'],
    [72, '0.0001'],
    [800, '0.00001']
  ])(
    'is about 0.01 pt long on paper at page scale %p',
    async (scale, length) => {
      const decimals = pdfCoordinateDecimals(scale)
      expect(await written([{ points: [7, 9, 7, 9] }], decimals, scale)).toBe(
        dot('7 9', length)
      )
      const onPaper = Number(length) * Math.abs(scale)
      expect(onPaper).toBeGreaterThan(PDF_COORD_TOLERANCE_PT / 2)
      expect(onPaper).toBeLessThan(PDF_COORD_TOLERANCE_PT * 1.5)
    }
  )

  it('is never shorter than the last decimal', async () => {
    const points = [7, 9, 7, 9]
    expect(await written([{ points }], 0, 1)).toBe(dot('7 9', '1'))
    expect(await written([{ points }], 8, 1e8)).toBe(dot('7 9', '0.00000001'))
  })

  it('keeps the dash pattern, which may start with a gap', async () => {
    const dashed = { ...style, dashArray: [5, 3], dashPhase: 5 }
    const text = await content([[{ points: [7, 9, 7.1, 9], style: dashed }]], 0)
    expect(text).toContain(`[5 3] 5 d\n${dot('7 9', '1')}S\n`)
  })

  it('moves the origin for the dot only', async () => {
    const text = await content(
      [[{ points: [7, 9, 7, 9] }], [{ points: [7, 9, 8, 9] }]],
      0
    )
    const [first, second, ...rest] = text.split('Q\n')
    expect(first).toMatch(/^q\n[^Q]* cm\n[^Q]*S\n$/)
    expect(second).toMatch(/^q\n[^Q]* j\n7 9 m 8 9 l\nS\n$/)
    expect(rest).toEqual([''])
  })

  it('leaves dots alone when the stroke has other places', async () => {
    const at = { points: [7, 9, 7.1, 9] }
    expect(await written([at, { points: [20, 9, 20.1, 9] }], 0)).toBe(
      '7 9 m 7 9 l\n20 9 m 20 9 l\n'
    )
    expect(await written([at, { points: [7, 12, 7.1, 12] }], 0)).toBe(
      '7 9 m 7 9 l\n7 12 m 7 12 l\n'
    )
    expect(await written([at, { points: [20, 9, 7, 9] }], 0)).toBe(
      '7 9 m 7 9 l\n20 9 m 7 9 l\n'
    )
  })

  it('leaves strokes alone that keep two points in the file', async () => {
    expect(await written([{ points: [7.4, 9, 7.6, 9] }], 0)).toBe(
      '7 9 m 8 9 l\n'
    )
    expect(await written([{ points: [7, 9.4, 7, 9.6] }], 0)).toBe(
      '7 9 m 7 10 l\n'
    )
    expect(await written([{ points: [7, 9, 6, 9] }], 0)).toBe('7 9 m 6 9 l\n')
    expect(await written([{ points: [7, 9, 30, 40, 7, 9] }], 0)).toBe(
      '7 9 m 30 40 l 7 9 l\n'
    )
  })
})
