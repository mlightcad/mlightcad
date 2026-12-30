import * as THREE from 'three'
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { AcTrBufferGeometryUtil } from './AcTrBufferGeometryUtil.js'
import type {
  AcTrClipCorner,
  AcTrSpatialClipRegion
} from './AcTrSpatialClipRegion.js'
import {
  isThreeGeometryLeaf,
  isThreeLineSegments,
  isThreeLineSegments2,
  isThreeMesh,
  isThreePoints
} from './AcTrThreeObjectGuards.js'

const _box = /*@__PURE__*/ new THREE.Box3()
const _start = /*@__PURE__*/ new THREE.Vector3()
const _end = /*@__PURE__*/ new THREE.Vector3()

/**
 * Where a geometry is relative to a clip region.
 *
 * @param toRegion - Maps the vertices to the plane of the region.
 */
export function actrClassifyGeometry(
  geometry: THREE.BufferGeometry,
  region: AcTrSpatialClipRegion,
  toRegion: THREE.Matrix4
): 'inside' | 'outside' | 'crossing' {
  const bounds =
    geometry.boundingBox ??
    AcTrBufferGeometryUtil.safeComputeBoundingBox(geometry)
  if (!bounds || bounds.isEmpty()) {
    return 'inside'
  }
  const { min, max } = _box.copy(bounds).applyMatrix4(toRegion)
  return region.classifyBox(min.x, min.y, max.x, max.y)
}

/**
 * Cuts the geometry of one drawable by a clip region.
 *
 * The source geometry is never changed: it may belong to a block template.
 * New vertices lie on the segments and triangles of the source and get all of
 * its attributes interpolated (colours, UV, gradient place, dash distance).
 *
 * @param toRegion - Maps the vertices to the plane of the region.
 * @returns The source itself when all of it is visible, `undefined` when
 *   nothing is.
 */
export function actrClipDrawableGeometry(
  object: THREE.Object3D & { geometry: THREE.BufferGeometry },
  region: AcTrSpatialClipRegion,
  toRegion: THREE.Matrix4
): THREE.BufferGeometry | undefined {
  const place = actrClassifyGeometry(object.geometry, region, toRegion)
  if (place !== 'crossing') {
    return place === 'inside' ? object.geometry : undefined
  }
  if (isThreeLineSegments2(object)) {
    return clipWideSegments(
      (object as LineSegments2).geometry,
      region,
      toRegion
    )
  }
  if (isThreeLineSegments(object)) {
    let source = object.geometry
    if (
      !source.hasAttribute('lineDistance') &&
      AcTrBufferGeometryUtil.hasPatternLineShader(
        object.material as THREE.Material
      )
    ) {
      // Dashes go on as if the segment was whole.
      source = source.clone()
      AcTrBufferGeometryUtil.computeSegmentLineDistances(source)
    }
    return clipPrimitives(source, region, toRegion, 2)
  }
  if (isThreePoints(object)) {
    return clipPrimitives(object.geometry, region, toRegion, 1)
  }
  if (isThreeMesh(object)) {
    return clipPrimitives(object.geometry, region, toRegion, 3)
  }
  return object.geometry
}

/**
 * Maps a boundary to the XY plane, where it is clipped at right angles.
 *
 * Usually it is there already. The boundary of a MINSERT is given in the space
 * the array is in, so it stands upright in an elevation.
 */
export function actrClipPlaneMatrix(
  points: readonly THREE.Vector3[]
): THREE.Matrix4 {
  const longest = (vectors: THREE.Vector3[]) =>
    vectors.reduce(
      (a, b) => (b.lengthSq() > a.lengthSq() ? b : a),
      new THREE.Vector3()
    )
  const [origin] = points
  const arms = points.map(p => p.clone().sub(origin))
  const x = longest(arms)
  const z = longest(arms.map(arm => x.clone().cross(arm)))
  if (Math.hypot(z.x, z.y) <= 1e-6 * Math.abs(z.z)) {
    return new THREE.Matrix4()
  }
  x.normalize()
  z.normalize()
  return new THREE.Matrix4()
    .makeBasis(x, z.clone().cross(x), z)
    .setPosition(origin)
    .invert()
}

/**
 * Inverse of a transform for drawings in a plane. An INSERT may have a Z scale
 * of zero, which leaves the plane as it is but has no inverse otherwise.
 */
export function actrInvertPlaneTransform(matrix: THREE.Matrix4): THREE.Matrix4 {
  const result = matrix.clone()
  if (matrix.determinant() === 0) {
    const x = new THREE.Vector3().setFromMatrixColumn(matrix, 0)
    const z = new THREE.Vector3().setFromMatrixColumn(matrix, 1)
    z.crossVectors(x, z).normalize().toArray(result.elements, 8)
  }
  return result.invert()
}

/** Bounds of all geometry under an object, mapped by `matrix`. */
export function actrMeasureGeometry(
  object: THREE.Object3D,
  matrix: THREE.Matrix4
): THREE.Box3 {
  const result = new THREE.Box3()
  if (isThreeGeometryLeaf(object)) {
    const bounds = AcTrBufferGeometryUtil.safeComputeBoundingBox(
      object.geometry
    )
    if (bounds) {
      result.copy(bounds).applyMatrix4(matrix)
    }
  }
  for (const child of object.children) {
    result.union(
      actrMeasureGeometry(child, matrix.clone().multiply(child.matrix))
    )
  }
  return result
}

/**
 * Returns a function that narrows a box to its visible part, which may be
 * empty.
 *
 * @param toRegion - Maps the plane of the boxes to the plane of the region.
 */
export function actrCreateBoxClipper(
  region: AcTrSpatialClipRegion,
  toRegion: THREE.Matrix4
): (box: THREE.Box3) => THREE.Box3 {
  const [xx, xy, , , yx, yy, , , , , , , x0, y0] = toRegion.elements
  const det = xx * yy - xy * yx
  const toBox = ([x, y]: readonly [number, number]) =>
    [
      ((x - x0) * yy - (y - y0) * yx) / det,
      ((y - y0) * xx - (x - x0) * xy) / det
    ] as const
  const edges = region.edges.map(([a, b]) => [toBox(a), toBox(b)] as const)
  const reach = (region.tolerance * Math.hypot(xx, xy, yx, yy)) / Math.abs(det)

  return box => {
    const result = new THREE.Box3()
    if (box.isEmpty()) {
      return result
    }
    const { min, max } = box
    const add = (x: number, y: number) => {
      result.expandByPoint(_start.set(x, y, min.z).clamp(min, max))
      result.expandByPoint(_start.setZ(max.z))
    }
    // The visible part is bounded by corners of the box that are visible and
    // by the pieces of the boundary in the box.
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        if (region.contains(x * xx + y * yx + x0, x * xy + y * yy + y0)) {
          add(x, y)
        }
      }
    }
    for (const [[ax, ay], [bx, by]] of edges) {
      const dx = bx - ax
      const dy = by - ay
      let start = 0
      let end = 1
      for (const [from, delta, low, high] of [
        [ax, dx, min.x - reach, max.x + reach],
        [ay, dy, min.y - reach, max.y + reach]
      ]) {
        if (delta === 0) {
          end = from < low || from > high ? -1 : end
          continue
        }
        const a = (low - from) / delta
        const b = (high - from) / delta
        start = Math.max(start, Math.min(a, b))
        end = Math.min(end, Math.max(a, b))
      }
      if (start <= end) {
        add(ax + dx * start, ay + dy * start)
        add(ax + dx * end, ay + dy * end)
      }
    }
    return result
  }
}

function unitWeights(count: number, index: number): number[] {
  return Array.from({ length: count }, (_, i) => (i === index ? 1 : 0))
}

/** Cuts points (`size` 1), segments (2) or triangles (3). */
function clipPrimitives(
  source: THREE.BufferGeometry,
  region: AcTrSpatialClipRegion,
  toRegion: THREE.Matrix4,
  size: 1 | 2 | 3
): THREE.BufferGeometry | undefined {
  const position = source.getAttribute('position')
  const places = new Float64Array(position.count * 2)
  for (let i = 0; i < position.count; i++) {
    _start.fromBufferAttribute(position, i).applyMatrix4(toRegion)
    places[i * 2] = _start.x
    places[i * 2 + 1] = _start.y
  }

  const index = source.getIndex()
  const count = index ? index.count : position.count
  const writer = new ClippedGeometryWriter(source)
  const groups = source.groups.length
    ? source.groups
    : [{ start: 0, count, materialIndex: undefined }]
  const corners: AcTrClipCorner[] = Array.from({ length: size }, (_, i) => ({
    x: 0,
    y: 0,
    weights: unitWeights(size, i)
  }))
  const vertices = new Array<number>(size)
  for (const group of groups) {
    writer.startGroup()
    const last = Math.min(count, group.start + group.count) - size
    for (let first = group.start; first <= last; first += size) {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (let i = 0; i < size; i++) {
        vertices[i] = index ? index.getX(first + i) : first + i
        const x = (corners[i].x = places[vertices[i] * 2])
        const y = (corners[i].y = places[vertices[i] * 2 + 1])
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
      const place = region.classifyBox(minX, minY, maxX, maxY)
      if (place === 'inside') {
        corners.forEach(corner => writer.add(vertices, corner.weights))
      } else if (place === 'crossing') {
        clipPrimitive(region, corners).forEach(weights =>
          writer.add(vertices, weights)
        )
      }
    }
    writer.endGroup(group.materialIndex)
  }
  return writer.finish()
}

/** Corners of what is left of one point, segment or triangle. */
function clipPrimitive(
  region: AcTrSpatialClipRegion,
  corners: readonly AcTrClipCorner[]
): (readonly number[])[] {
  const [a, b] = corners
  if (corners.length === 1) {
    // `classifyBox` drops points outside, so this one lies on the boundary.
    return [a.weights]
  }
  if (corners.length === 2) {
    return region
      .clipSegment(a.x, a.y, b.x, b.y)
      .flat()
      .map(t => [1 - t, t])
  }
  return region.clipPolygon(corners).flatMap(polygon => {
    const fan: (readonly number[])[] = []
    for (let i = 2; i < polygon.length; i++) {
      fan.push(polygon[0].weights, polygon[i - 1].weights, polygon[i].weights)
    }
    return fan
  })
}

/**
 * Collects the vertices of a clipped geometry with every attribute of the
 * source. Indexed sources stay indexed, since both kinds are batched apart.
 */
class ClippedGeometryWriter {
  private readonly names: string[]
  private readonly values: number[][]
  private readonly indices: number[] = []
  private readonly groups: Array<{
    start: number
    count: number
    materialIndex?: number
  }> = []
  /** New index of the source vertices that are used as they are. */
  private readonly reused = new Map<number, number>()
  private vertexCount = 0
  private groupStart = 0

  constructor(private readonly source: THREE.BufferGeometry) {
    this.names = Object.keys(source.attributes)
    this.values = this.names.map(() => [])
  }

  startGroup() {
    this.groupStart = this.indices.length
  }

  endGroup(materialIndex?: number) {
    const count = this.indices.length - this.groupStart
    if (count > 0) {
      this.groups.push({ start: this.groupStart, count, materialIndex })
    }
  }

  /** Adds a corner: the weighted sum of source vertices. */
  add(vertices: readonly number[], weights: readonly number[]) {
    const whole = this.source.index ? weights.indexOf(1) : -1
    const known = whole < 0 ? undefined : this.reused.get(vertices[whole])
    if (known !== undefined) {
      this.indices.push(known)
      return
    }
    this.names.forEach((name, k) => {
      const attribute = this.source.getAttribute(name)
      for (let c = 0; c < attribute.itemSize; c++) {
        let value = 0
        weights.forEach((w, i) => {
          value += w && w * attribute.getComponent(vertices[i], c)
        })
        this.values[k].push(value)
      }
    })
    if (whole >= 0) {
      this.reused.set(vertices[whole], this.vertexCount)
    }
    this.indices.push(this.vertexCount++)
  }

  finish(): THREE.BufferGeometry | undefined {
    if (this.vertexCount === 0) {
      return undefined
    }
    const geometry = new THREE.BufferGeometry()
    this.names.forEach((name, k) => {
      const { array, itemSize, normalized } = this.source.getAttribute(name)
      const TypedArray = array.constructor as new (
        values: number[]
      ) => typeof array
      const values = normalized
        ? this.values[k].map(value =>
            THREE.MathUtils.normalize(value, array as Float32Array)
          )
        : this.values[k]
      geometry.setAttribute(
        name,
        new THREE.BufferAttribute(new TypedArray(values), itemSize, normalized)
      )
    })
    if (this.source.index) {
      geometry.setIndex(this.indices)
    }
    if (this.source.groups.length) {
      this.groups.forEach(g =>
        geometry.addGroup(g.start, g.count, g.materialIndex)
      )
    }
    return withBounds(geometry, this.source)
  }
}

function clipWideSegments(
  source: LineSegmentsGeometry,
  region: AcTrSpatialClipRegion,
  toRegion: THREE.Matrix4
): LineSegmentsGeometry | undefined {
  const pairs = [
    ['instanceStart', 'instanceEnd'],
    ['instanceColorStart', 'instanceColorEnd'],
    ['instanceDistanceStart', 'instanceDistanceEnd']
  ]
    .filter(([name]) => source.hasAttribute(name))
    .map(names => ({
      names,
      ends: names.map(name => source.getAttribute(name)),
      values: [] as number[]
    }))
  const [starts, finishes] = pairs[0].ends
  for (let i = 0; i < starts.count; i++) {
    _start.fromBufferAttribute(starts, i).applyMatrix4(toRegion)
    _end.fromBufferAttribute(finishes, i).applyMatrix4(toRegion)
    const parts = region.clipSegment(_start.x, _start.y, _end.x, _end.y)
    for (const t of parts.flat()) {
      for (const { ends, values } of pairs) {
        for (let c = 0; c < ends[0].itemSize; c++) {
          values.push(
            ends[0].getComponent(i, c) * (1 - t) +
              ends[1].getComponent(i, c) * t
          )
        }
      }
    }
  }
  if (pairs[0].values.length === 0) {
    return undefined
  }
  const geometry = new LineSegmentsGeometry()
  for (const { names, ends, values } of pairs) {
    const size = ends[0].itemSize
    const buffer = new THREE.InstancedInterleavedBuffer(
      new Float32Array(values),
      size * 2,
      1
    )
    names.forEach((name, end) =>
      geometry.setAttribute(
        name,
        new THREE.InterleavedBufferAttribute(buffer, size, size * end)
      )
    )
  }
  geometry.instanceCount = pairs[0].values.length / 6
  return withBounds(geometry, source)
}

function withBounds<T extends THREE.BufferGeometry>(
  geometry: T,
  source: THREE.BufferGeometry
): T {
  geometry.userData = { ...source.userData }
  AcTrBufferGeometryUtil.safeComputeBoundingBox(geometry)
  AcTrBufferGeometryUtil.safeComputeBoundingSphere(geometry)
  return geometry
}
