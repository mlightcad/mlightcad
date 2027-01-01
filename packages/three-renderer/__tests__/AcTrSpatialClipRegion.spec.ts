import { log } from '@mlightcad/data-model'

import {
  ACTR_MAX_CLIP_CROSSINGS,
  ACTR_MAX_CLIP_VERTICES,
  type AcTrClipCorner,
  AcTrSpatialClipRegion
} from '../src/util/AcTrSpatialClipRegion'

type Point = { x: number; y: number }

const ring = (...points: [number, number][]): Point[] =>
  points.map(([x, y]) => ({ x, y }))

const RECTANGLE = ring([0, 0], [10, 0], [10, 5], [0, 5])
const L_SHAPE = ring([0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10])
const BOW_TIE = ring([0, 0], [10, 10], [10, 0], [0, 10])
const STAR = [0, 2, 4, 1, 3].map(i => ({
  x: 10 * Math.sin((i * 2 * Math.PI) / 5),
  y: 10 * Math.cos((i * 2 * Math.PI) / 5)
}))

function region(points: Point[], inverted = false) {
  const result = AcTrSpatialClipRegion.create(points, inverted)
  if (!result) {
    throw new Error('no region')
  }
  return result
}

function area(points: readonly Point[]) {
  return (
    Math.abs(
      points.reduce((sum, p, i) => {
        const q = points[(i + 1) % points.length]
        return sum + p.x * q.y - q.x * p.y
      }, 0)
    ) / 2
  )
}

const corners = (points: Point[]): AcTrClipCorner[] =>
  points.map((p, i) => ({
    ...p,
    weights: points.map((_, k) => (k === i ? 1 : 0))
  }))

const visibleArea = (clip: AcTrSpatialClipRegion, polygon: Point[]) =>
  clip.clipPolygon(corners(polygon)).reduce((sum, p) => sum + area(p), 0)

const AROUND = ring([-20, -20], [20, -20], [20, 20], [-20, 20])

describe('AcTrSpatialClipRegion', () => {
  it('keeps the inside of a rectangle', () => {
    const clip = region(RECTANGLE)
    expect(clip.contains(5, 2.5)).toBe(true)
    expect(clip.contains(11, 2.5)).toBe(false)
    // What lies on the boundary is visible, like the frame.
    expect(clip.contains(10, 2.5)).toBe(true)
  })

  it('keeps the outside of an inverted rectangle, at any distance', () => {
    const clip = region(RECTANGLE, true)
    expect(clip.contains(5, 2.5)).toBe(false)
    expect(clip.contains(11, 2.5)).toBe(true)
    expect(clip.contains(-1e6, 3)).toBe(true)
    expect(clip.contains(4, 1e6)).toBe(true)
    expect(visibleArea(clip, AROUND)).toBeCloseTo(1600 - 50)
  })

  it('tells boxes outside, inside and on the boundary apart', () => {
    const clip = region(L_SHAPE)
    expect(clip.classifyBox(20, 20, 30, 30)).toBe('outside')
    // In the notch: outside, although inside the bounding box.
    expect(clip.classifyBox(6, 6, 8, 8)).toBe('outside')
    expect(clip.classifyBox(1, 1, 3, 3)).toBe('inside')
    expect(clip.classifyBox(0, 0, 10, 4)).toBe('inside')
    expect(clip.classifyBox(1, 1, 5, 5)).toBe('crossing')
    expect(clip.classifyBox(-20, -20, 20, 20)).toBe('crossing')

    const inverted = region(L_SHAPE, true)
    expect(inverted.classifyBox(20, 20, 30, 30)).toBe('inside')
    expect(inverted.classifyBox(1, 1, 3, 3)).toBe('outside')
  })

  it('shows all of a concave boundary', () => {
    const clip = region(L_SHAPE)
    expect(visibleArea(clip, AROUND)).toBeCloseTo(64)
    // Touches two corners, then goes through both arms.
    expect(clip.clipSegment(2, 12, 12, 2)).toEqual([])
    const parts = clip.clipSegment(-2, 8, 12, 1)
    expect(parts).toHaveLength(2)
    expect(parts[0][0]).toBeCloseTo(1 / 7)
    expect(parts[0][1]).toBeCloseTo(3 / 7)
    expect(parts[1][0]).toBeCloseTo(4 / 7)
    expect(parts[1][1]).toBeCloseTo(6 / 7)
  })

  it('applies the even-odd rule to a boundary that crosses itself', () => {
    const bowTie = region(BOW_TIE)
    expect(bowTie.contains(1, 5)).toBe(true)
    expect(bowTie.contains(9, 5)).toBe(true)
    expect(bowTie.contains(5, 1)).toBe(false)
    expect(bowTie.contains(5, 9)).toBe(false)
    expect(visibleArea(bowTie, AROUND)).toBeCloseTo(50)

    const star = region(STAR)
    expect(star.contains(0, 0)).toBe(false)
    expect(star.contains(0, 8)).toBe(true)
    expect(region(STAR, true).contains(0, 0)).toBe(true)
  })

  it('leaves out a hole joined to the outline by a slit', () => {
    const clip = region(
      ring(
        ...([
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
          [0, 0],
          [3, 3],
          [3, 7],
          [7, 7],
          [7, 3],
          [3, 3]
        ] as [number, number][])
      )
    )
    expect(clip.contains(5, 5)).toBe(false)
    expect(clip.contains(1, 5)).toBe(true)
    expect(visibleArea(clip, AROUND)).toBeCloseTo(84)
  })

  it('splits every polygon into a visible and a hidden part', () => {
    // Fixed pseudo-random boundaries, most of them cross themselves.
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 200; i++) {
      // Far from the origin too, where drawings in map coordinates are.
      const offset = i % 2 ? 5e5 : 0
      const shape = (count: number, size: number) =>
        Array.from({ length: count }, () => ({
          x: offset + random() * size,
          y: offset + random() * size
        }))
      const boundary = shape(3 + (i % 10), 10)
      const triangle = shape(3, 12)
      const [a, b] = triangle
      const [inside, outside] = [region(boundary), region(boundary, true)]
      expect(
        Math.abs(
          visibleArea(inside, triangle) +
            visibleArea(outside, triangle) -
            area(triangle)
        )
      ).toBeLessThan(1e-3)
      const shown = [inside, outside]
        .flatMap(clip => clip.clipSegment(a.x, a.y, b.x, b.y))
        .reduce((sum, [from, to]) => sum + to - from, 0)
      expect(shown).toBeCloseTo(1, 2)
    }
  })

  it('keeps a line that runs along the boundary', () => {
    const clip = region(RECTANGLE.map(p => ({ x: p.x + 5e5, y: p.y / 3 })))
    // Vertices are single precision.
    const y = Math.fround(5 / 3)
    expect(clip.clipSegment(5e5, y, 5e5 + 10, y)).toEqual([[0, 1]])
  })

  it('sends whatever lies on a side to the exact cut', () => {
    const clip = region(RECTANGLE)
    // Vertices are single precision, so a side is missed a little.
    for (const shift of [-1e-9, 0, 1e-9, -9e-6]) {
      expect(clip.classifyBox(shift, -100, shift, 100)).toBe('crossing')
      expect(clip.classifyBox(-100, shift, 100, shift)).toBe('crossing')
      expect(clip.classifyBox(shift, 1, shift, 1)).toBe('crossing')
    }
    const [[from, to]] = clip.clipSegment(-1e-9, -100, -1e-9, 100)
    expect(from).toBeCloseTo(0.5)
    expect(to).toBeCloseTo(0.525)

    const inverted = region(RECTANGLE, true)
    expect(inverted.classifyBox(1e-9, -100, 1e-9, 100)).toBe('crossing')
    expect(inverted.classifyBox(1e-9, 1, 1e-9, 4)).toBe('crossing')
    // Clear of all sides: no cut is needed.
    expect(clip.classifyBox(1, 1, 1, 4)).toBe('inside')
    expect(clip.classifyBox(-1, -100, -1, 100)).toBe('outside')
  })

  it('cuts a line on a side that is level except for rounding', () => {
    // What is left of an L after an INSERT was turned and turned back.
    const clip = region(
      L_SHAPE.map(({ x, y }, i) => ({ x, y: y + (i % 3) * 1e-15 }))
    )
    for (const [y, end] of [
      [0, 10],
      [4, 10],
      [10, 4]
    ]) {
      const [[from, to], ...more] = clip.clipSegment(-20, y, 80, y)
      expect(more).toEqual([])
      expect(from).toBeCloseTo(0.2)
      expect(to).toBeCloseTo((20 + end) / 100)
      expect(clip.contains(end + 1, y)).toBe(false)
    }
  })

  it('agrees with the exact cut about boxes at a side', () => {
    let seed = 11
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const answers = new Set<string>()
    const boundaries = [RECTANGLE, L_SHAPE, BOW_TIE]
    for (let i = 0; i < 3000; i++) {
      const angle = i % 2 ? random() * 7 : 0
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      const boundary = boundaries[i % 3].map(({ x, y }) => ({
        x: x * c - y * s,
        y: x * s + y * c
      }))
      const clip = region(boundary, i % 4 > 1)
      // A line or the outline of a room along a side, shifted a little.
      const k = i % boundary.length
      const [a, b] = [boundary[k], boundary[(k + 1) % boundary.length]]
      const along = { x: b.x - a.x, y: b.y - a.y }
      const at = (t: number, distance: number) => ({
        x: a.x + along.x * t - along.y * distance,
        y: a.y + along.y * t + along.x * distance
      })
      const shift = (random() - 0.5) * 8e-6
      const [from, to] = [random() * -2, 1 + random() * 2].map(t =>
        i % 5 ? t : Math.min(Math.max(t, 0), 1)
      )
      const depth = i % 7 ? 0 : random() - 0.5
      const outline = [
        at(from, shift),
        at(to, shift),
        at(to, shift + depth),
        at(from, shift + depth)
      ]
      const xs = outline.map(p => p.x)
      const ys = outline.map(p => p.y)
      const answer = clip.classifyBox(
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys)
      )
      answers.add(answer)
      const [p, q] = outline
      const visible = clip
        .clipSegment(p.x, p.y, q.x, q.y)
        .reduce((sum, [start, end]) => sum + end - start, 0)
      if (answer === 'inside') {
        expect(visible).toBeCloseTo(1, 4)
      } else if (answer === 'outside') {
        expect(visible).toBe(0)
      }
    }
    expect(answers.has('crossing')).toBe(true)
  })

  it('ignores points that do not describe a boundary', () => {
    expect(AcTrSpatialClipRegion.create([])).toBeUndefined()
    expect(
      AcTrSpatialClipRegion.create(ring([1, 1], [1, 1], [1, 1]))
    ).toBeUndefined()
    expect(
      AcTrSpatialClipRegion.create(ring([0, 0], [NaN, 0], [1, 1]))
    ).toBeUndefined()
  })

  it('shows nothing inside a boundary without area', () => {
    const line = ring([0, 0], [5, 5], [10, 10])
    expect(region(line).classifyBox(-20, -20, 20, 20)).toBe('outside')
    expect(region(line, true).classifyBox(-20, -20, 20, 20)).toBe('inside')
  })

  describe('limits', () => {
    let warn: jest.SpyInstance

    beforeEach(() => {
      warn = jest.spyOn(log, 'warn').mockImplementation(() => {})
    })

    afterEach(() => warn.mockRestore())

    it('takes the bounding rectangle of a boundary with too many vertices', () => {
      // A gear: concave, does not cross itself.
      const gear = (count: number) =>
        Array.from({ length: count }, (_, i) => {
          const angle = (i * 2 * Math.PI) / count
          const radius = i % 2 ? 10 : 8
          return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
        })
      expect(region(gear(ACTR_MAX_CLIP_VERTICES)).contains(9, 9)).toBe(false)
      expect(warn).not.toHaveBeenCalled()

      const clip = region(gear(ACTR_MAX_CLIP_VERTICES + 2))
      expect(clip.contains(9, 9)).toBe(true)
      expect(clip.contains(11, 0)).toBe(false)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0][0]).toContain('bounding rectangle')
    })

    it('takes the bounding rectangle of a boundary with too many crossings', () => {
      // Zigzags up and back: every pass crosses the others many times.
      const zigzag = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          x: (i * 7919) % 101,
          y: (i * 104729) % 97
        }))
      const clip = region(zigzag(100), true)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0][0]).toContain(`${ACTR_MAX_CLIP_CROSSINGS}`)
      expect(clip.contains(50, 50)).toBe(false)
      expect(clip.contains(200, 50)).toBe(true)
    })
  })
})
