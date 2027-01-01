import { log } from '@mlightcad/data-model'
import { GeometryEpsilon, PolyBool } from '@velipso/polybool'
import * as THREE from 'three'

/**
 * XCLIP payload written by data-model onto drawn INSERT groups
 * (`userData.spatialClip`).
 */
export interface AcTrSpatialClipUserData {
  points: Array<{ x: number; y: number; z?: number }>
  displayBoundary?: boolean
  /** When true, keep geometry outside the boundary (XCLIP Invert). */
  inverted?: boolean
}

/** Boundaries with more vertices are replaced by their bounding rectangle. */
export const ACTR_MAX_CLIP_VERTICES = 2000
/** Boundaries that cross themselves more often are replaced the same way. */
export const ACTR_MAX_CLIP_CROSSINGS = 500

/** Smallest feature of a boundary that matters, relative to its size. */
const RELATIVE_TOLERANCE = 1e-6

type Point = [number, number]
type Edge = [Point, Point]

/** The half plane on the left of a directed edge. */
interface HalfPlane {
  x: number
  y: number
  /** Unit normal pointing into the kept side. */
  nx: number
  ny: number
}

/** Convex part of a region, unbounded parts have infinite limits. */
interface ConvexPiece {
  planes: HalfPlane[]
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Corner of a polygon being clipped, as a mix of the original corners. */
export interface AcTrClipCorner {
  x: number
  y: number
  weights: readonly number[]
}

/**
 * The visible area of an XCLIP boundary in its own XY plane.
 *
 * The even-odd rule decides what is inside, so concave boundaries, boundaries
 * with holes and boundaries that cross themselves work the same way. The area
 * is kept as convex pieces, which makes clipping a segment or a triangle a
 * matter of half planes. What lies on the boundary counts as inside: vertices
 * are single precision, and the frame of the clip has to survive it.
 */
export class AcTrSpatialClipRegion {
  private constructor(
    private readonly pieces: ConvexPiece[],
    /** Sides of the rings that separate visible from hidden. */
    readonly edges: ReadonlyArray<Edge>,
    /** What is closer to the boundary than this lies on it. */
    readonly tolerance: number,
    private readonly inverted: boolean
  ) {}

  /**
   * Builds the region of a boundary.
   *
   * @returns `undefined` when the points do not describe any boundary, the
   *   content must stay unclipped then.
   */
  static create(
    points: ReadonlyArray<{ x: number; y: number }>,
    inverted = false
  ): AcTrSpatialClipRegion | undefined {
    if (!points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) {
      return undefined
    }
    const box = new THREE.Box2().setFromPoints(
      points.map(p => new THREE.Vector2(p.x, p.y))
    )
    const size = Math.max(box.max.x - box.min.x, box.max.y - box.min.y)
    if (!(size > 0)) {
      return undefined
    }

    // Work around the origin and in units of the boundary: PolyBool takes an
    // absolute tolerance, and drawings are often far from the origin.
    const center = box.getCenter(new THREE.Vector2())
    const toWorld = ([x, y]: Point): Point => [
      x * size + center.x,
      y * size + center.y
    ]
    const ring = removeRepeatedPoints(
      points.map(p => [(p.x - center.x) / size, (p.y - center.y) / size])
    )
    let rings = resolveEvenOddRings(ring)
    if (!rings) {
      const { x, y } = box.getSize(new THREE.Vector2()).divideScalar(2 * size)
      rings = [rectangle(-x, -y, x, y)]
    }

    rings = rings.map(r => r.map(toWorld))
    const [outline] = rings
    let pieces: ConvexPiece[]
    if (inverted) {
      const { min, max } = box.clone().expandByScalar(size / 2)
      const frame = rectangle(min.x, min.y, max.x, max.y)
      pieces = [
        ...splitEvenOdd([frame, ...rings]),
        ...outsideRectangle(min.x, min.y, max.x, max.y)
      ]
    } else if (rings.length === 1 && isConvex(outline)) {
      pieces = [convexPiece(outline)]
    } else {
      pieces = splitEvenOdd(rings)
    }
    const reach = Math.max(
      ...[box.min.x, box.min.y, box.max.x, box.max.y].map(Math.abs)
    )
    return new AcTrSpatialClipRegion(
      pieces,
      rings.flatMap(edgesOf),
      Math.max(size * RELATIVE_TOLERANCE, reach * 1e-12),
      inverted
    )
  }

  /** True when the point is visible. */
  contains(x: number, y: number): boolean {
    return this.pieces.some(piece =>
      piece.planes.every(plane => distance(plane, x, y) >= -this.tolerance)
    )
  }

  /**
   * Where a box is relative to the region.
   *
   * The answer agrees with the exact cut of whatever is in the box. Content
   * that ends on the boundary is inside. Content that may lie on it has to be
   * cut: a line on a side has a flat box, and it can run past the corners.
   */
  classifyBox(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number
  ): 'inside' | 'outside' | 'crossing' {
    const x = (minX + maxX) / 2
    const y = (minY + maxY) / 2
    const halfX = (maxX - minX) / 2
    const halfY = (maxY - minY) / 2
    const slack = this.tolerance
    const thick = halfX > slack && halfY > slack
    // Even-odd by the sides, since `contains` also takes what is just outside.
    let visible = this.inverted
    let near = false
    for (const edge of this.edges) {
      const [a, b] = edge
      if (segmentTouchesBox(a, b, x, y, halfX + slack, halfY + slack)) {
        if (
          !thick ||
          segmentTouchesBox(a, b, x, y, halfX - slack, halfY - slack)
        ) {
          return 'crossing'
        }
        near = true
      }
      if (a[1] > y !== b[1] > y && x < xAt(edge, y)) {
        visible = !visible
      }
    }
    if (visible) {
      return 'inside'
    }
    // The outline of a room next door has a side on the boundary.
    return near ? 'crossing' : 'outside'
  }

  /**
   * Visible parts of a segment as ranges of its parameter, in order.
   */
  clipSegment(ax: number, ay: number, bx: number, by: number): Point[] {
    const minX = Math.min(ax, bx) - this.tolerance
    const maxX = Math.max(ax, bx) + this.tolerance
    const minY = Math.min(ay, by) - this.tolerance
    const maxY = Math.max(ay, by) + this.tolerance
    const parts: Point[] = []
    for (const piece of this.pieces) {
      if (!overlaps(piece, minX, minY, maxX, maxY)) {
        continue
      }
      let start = 0
      let end = 1
      for (const plane of piece.planes) {
        const a = distance(plane, ax, ay) + this.tolerance
        const b = distance(plane, bx, by) + this.tolerance
        if (a < 0 && b < 0) {
          end = -1
          break
        }
        if (a < 0) {
          start = Math.max(start, a / (a - b))
        } else if (b < 0) {
          end = Math.min(end, a / (a - b))
        }
      }
      if (start < end) {
        parts.push([start, end])
      }
    }
    // Pieces overlap by the tolerance, so parts that belong together do too.
    parts.sort((a, b) => a[0] - b[0])
    const merged: Point[] = []
    for (const part of parts) {
      const last = merged[merged.length - 1]
      if (last && part[0] <= last[1]) {
        last[1] = Math.max(last[1], part[1])
      } else {
        merged.push(part)
      }
    }
    // A segment that only touches the boundary would leave a dot there.
    const least = (4 * this.tolerance) / Math.hypot(bx - ax, by - ay)
    return merged.filter(
      ([start, end]) => end - start > least || (start === 0 && end === 1)
    )
  }

  /**
   * Visible parts of a convex polygon, each one convex again.
   */
  clipPolygon(corners: readonly AcTrClipCorner[]): AcTrClipCorner[][] {
    const xs = corners.map(c => c.x)
    const ys = corners.map(c => c.y)
    const minX = Math.min(...xs)
    const minY = Math.min(...ys)
    const maxX = Math.max(...xs)
    const maxY = Math.max(...ys)
    const parts: AcTrClipCorner[][] = []
    for (const piece of this.pieces) {
      if (!overlaps(piece, minX, minY, maxX, maxY)) {
        continue
      }
      let polygon: readonly AcTrClipCorner[] = corners
      for (const plane of piece.planes) {
        const x = plane.nx > 0 ? minX : maxX
        const y = plane.ny > 0 ? minY : maxY
        if (distance(plane, x, y) >= -this.tolerance) {
          // Keeps the whole bounding box, as most edges of a round boundary do.
          continue
        }
        polygon = cutPolygon(polygon, plane, this.tolerance)
        if (polygon.length < 3) {
          break
        }
      }
      if (polygon.length >= 3) {
        parts.push([...polygon])
      }
    }
    return parts
  }
}

function distance(plane: HalfPlane, x: number, y: number) {
  return (x - plane.x) * plane.nx + (y - plane.y) * plane.ny
}

function overlaps(
  piece: ConvexPiece,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
) {
  return (
    piece.minX <= maxX &&
    piece.maxX >= minX &&
    piece.minY <= maxY &&
    piece.maxY >= minY
  )
}

/** Sutherland-Hodgman step. Corners within the tolerance stay as they are. */
function cutPolygon(
  polygon: readonly AcTrClipCorner[],
  plane: HalfPlane,
  tolerance: number
): readonly AcTrClipCorner[] {
  const sides = polygon.map(corner => distance(plane, corner.x, corner.y))
  if (sides.every(side => side >= -tolerance)) {
    return polygon
  }
  const result: AcTrClipCorner[] = []
  polygon.forEach((a, i) => {
    const next = (i + 1) % polygon.length
    const b = polygon[next]
    if (sides[i] >= -tolerance) {
      result.push(a)
    }
    if (
      (sides[i] > tolerance && sides[next] < -tolerance) ||
      (sides[i] < -tolerance && sides[next] > tolerance)
    ) {
      const t = sides[i] / (sides[i] - sides[next])
      result.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        weights: a.weights.map((w, k) => w + (b.weights[k] - w) * t)
      })
    }
  })
  return result
}

/** Separating axis test of a segment and a box given by center and half size. */
function segmentTouchesBox(
  a: Point,
  b: Point,
  x: number,
  y: number,
  halfX: number,
  halfY: number
) {
  const ax = a[0] - x
  const ay = a[1] - y
  const bx = b[0] - x
  const by = b[1] - y
  if (
    Math.min(ax, bx) > halfX ||
    Math.max(ax, bx) < -halfX ||
    Math.min(ay, by) > halfY ||
    Math.max(ay, by) < -halfY
  ) {
    return false
  }
  const dx = bx - ax
  const dy = by - ay
  return (
    Math.abs(ax * dy - ay * dx) <= halfX * Math.abs(dy) + halfY * Math.abs(dx)
  )
}

function rectangle(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): Point[] {
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY]
  ]
}

/** Drops points that repeat the one before them, also around the end. */
function removeRepeatedPoints(ring: Point[]): Point[] {
  return ring.filter((p, i) => {
    const previous = ring[(i || ring.length) - 1]
    return p[0] !== previous[0] || p[1] !== previous[1]
  })
}

function twiceArea(ring: readonly Point[]) {
  return ring.reduce((sum, [x, y], i) => {
    const next = ring[(i + 1) % ring.length]
    return sum + x * next[1] - next[0] * y
  }, 0)
}

function isConvex(ring: readonly Point[]) {
  let turned = 0
  let direction = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    const c = ring[(i + 2) % ring.length]
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const vx = c[0] - b[0]
    const vy = c[1] - b[1]
    const turn = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    turned += turn
    if (Math.abs(turn) < 1e-9) {
      continue
    }
    if (turn * direction < 0 || Math.abs(turn) > Math.PI - 1e-9) {
      return false
    }
    direction = Math.sign(turn)
  }
  // A star turns the same way at every corner, but more than once around.
  return Math.abs(Math.abs(turned) - 2 * Math.PI) < 1e-6
}

/** Number of edge pairs that cross, counted up to `limit`. */
function countCrossings(ring: readonly Point[], limit: number) {
  const side = (a: Point, b: Point, c: Point) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  let count = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    for (let j = i + 2; j < ring.length && count <= limit; j++) {
      const c = ring[j]
      const d = ring[(j + 1) % ring.length]
      if (
        side(a, b, c) * side(a, b, d) < 0 &&
        side(c, d, a) * side(c, d, b) < 0
      ) {
        count++
      }
    }
  }
  return count
}

/**
 * Splits a boundary into simple rings that bound its even-odd area.
 *
 * @returns No rings for a boundary without area, `undefined` when the
 *   boundary has to be replaced by its bounding rectangle.
 */
function resolveEvenOddRings(ring: Point[]): Point[][] | undefined {
  if (ring.length < 3) {
    return []
  }
  if (isConvex(ring)) {
    return [ring]
  }
  const fallback = (reason: string) => {
    log.warn(
      `XCLIP boundary ${reason}, clipping by its bounding rectangle instead`
    )
    return undefined
  }
  if (ring.length > ACTR_MAX_CLIP_VERTICES) {
    return fallback(`has more than ${ACTR_MAX_CLIP_VERTICES} vertices`)
  }
  if (countCrossings(ring, ACTR_MAX_CLIP_CROSSINGS) > ACTR_MAX_CLIP_CROSSINGS) {
    return fallback(`crosses itself more than ${ACTR_MAX_CLIP_CROSSINGS} times`)
  }
  let error: unknown
  // PolyBool may throw when its tolerance falls on a feature of the boundary.
  for (const epsilon of [1e-10, 1e-9, 1e-8, 1e-7]) {
    try {
      const polybool = new PolyBool(new GeometryEpsilon(epsilon))
      // The union drops edges with nothing or everything on both sides, such
      // as the slit that joins a hole to the outline.
      const { regions } = polybool.union(
        { regions: [ring], inverted: false },
        { regions: [], inverted: false }
      )
      return regions.filter(
        r => r.length > 2 && Math.abs(twiceArea(r)) > RELATIVE_TOLERANCE ** 2
      )
    } catch (e) {
      error = e
    }
  }
  return fallback(`cannot be resolved (${error})`)
}

/**
 * Splits the area inside an odd number of rings into convex pieces.
 *
 * The rings must not cross, touching is fine. Between the heights of two
 * neighbouring vertices the edges keep their order from left to right, so the
 * area there lies between the first and the second one, the third and the
 * fourth one, and so on.
 */
function splitEvenOdd(rings: readonly Point[][]): ConvexPiece[] {
  const edges = rings
    .flatMap(edgesOf)
    .filter(([a, b]) => a[1] !== b[1])
    // Upwards, and by the lower end.
    .map(([a, b]): Edge => (a[1] < b[1] ? [a, b] : [b, a]))
    .sort((e, f) => e[0][1] - f[0][1])
  const heights = [...new Set(edges.flat().map(p => p[1]))].sort(
    (a, b) => a - b
  )
  const pieces: ConvexPiece[] = []
  let started = 0
  let active: Edge[] = []
  /** Pieces that end at the current height, by their left edge. */
  let open = new Map<Edge, { right: Edge; bottom: number }>()
  const close = (left: Edge, right: Edge, bottom: number, top: number) => {
    const ends = [left, right].flatMap(edge => [
      xAt(edge, bottom),
      xAt(edge, top)
    ])
    pieces.push(
      createPiece(
        [halfPlane(left[1], left[0]), halfPlane(right[0], right[1])],
        Math.min(...ends),
        bottom,
        Math.max(...ends),
        top
      )
    )
  }
  for (let i = 0; i + 1 < heights.length; i++) {
    const bottom = heights[i]
    const middle = (bottom + heights[i + 1]) / 2
    active = active.filter(edge => edge[1][1] > bottom)
    while (started < edges.length && edges[started][0][1] <= bottom) {
      active.push(edges[started++])
    }
    active.sort((e, f) => xAt(e, middle) - xAt(f, middle))
    const next: typeof open = new Map()
    for (let k = 0; k + 1 < active.length; k += 2) {
      const [left, right] = [active[k], active[k + 1]]
      const same = open.get(left)
      const goesOn = same?.right === right
      next.set(left, { right, bottom: goesOn ? same.bottom : bottom })
      if (goesOn) {
        open.delete(left)
      }
    }
    open.forEach((piece, left) =>
      close(left, piece.right, piece.bottom, bottom)
    )
    open = next
  }
  open.forEach((piece, left) =>
    close(left, piece.right, piece.bottom, heights[heights.length - 1])
  )
  return pieces
}

function xAt([a, b]: Edge, y: number) {
  return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])
}

function edgesOf(ring: readonly Point[]): Edge[] {
  return ring.map((p, i) => [p, ring[(i + 1) % ring.length]])
}

/** The side to the left when going from `a` to `b`. */
function halfPlane(a: Point, b: Point): HalfPlane {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  return {
    x: a[0],
    y: a[1],
    nx: (a[1] - b[1]) / length,
    ny: (b[0] - a[0]) / length
  }
}

/**
 * Limits a piece by its bounding box as well.
 *
 * The sides alone do not hold what is within the tolerance of a sharp corner.
 * Rounding makes the level side of a boundary a piece of almost no height, and
 * a line along that side would go on without end.
 */
function createPiece(
  sides: HalfPlane[],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): ConvexPiece {
  const planes = [
    ...sides,
    { x: 0, y: minY, nx: 0, ny: 1 },
    { x: 0, y: maxY, nx: 0, ny: -1 },
    { x: minX, y: 0, nx: 1, ny: 0 },
    { x: maxX, y: 0, nx: -1, ny: 0 }
  ]
  return { planes, minX, minY, maxX, maxY }
}

function convexPiece(ring: readonly Point[]): ConvexPiece {
  const ccw = twiceArea(ring) > 0 ? ring : [...ring].reverse()
  const xs = ring.map(p => p[0])
  const ys = ring.map(p => p[1])
  return createPiece(
    edgesOf(ccw).map(([a, b]) => halfPlane(a, b)),
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs),
    Math.max(...ys)
  )
}

/** Everything around a rectangle: left, right, and between them below, above. */
function outsideRectangle(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): ConvexPiece[] {
  const all = {
    minX: -Infinity,
    minY: -Infinity,
    maxX: Infinity,
    maxY: Infinity
  }
  const leftOf = (x: number): HalfPlane => ({ x, y: minY, nx: -1, ny: 0 })
  const rightOf = (x: number): HalfPlane => ({ x, y: minY, nx: 1, ny: 0 })
  const between = [rightOf(minX), leftOf(maxX)]
  return [
    { ...all, maxX: minX, planes: [leftOf(minX)] },
    { ...all, minX: maxX, planes: [rightOf(maxX)] },
    {
      ...all,
      minX,
      maxX,
      maxY: minY,
      planes: [...between, { x: minX, y: minY, nx: 0, ny: -1 }]
    },
    {
      ...all,
      minX,
      maxX,
      minY: maxY,
      planes: [...between, { x: minX, y: maxY, nx: 0, ny: 1 }]
    }
  ]
}
