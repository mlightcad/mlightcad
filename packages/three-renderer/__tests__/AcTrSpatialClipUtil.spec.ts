import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { AcTrSpatialClipRegion } from '../src/util/AcTrSpatialClipRegion'
import {
  actrClipDrawableGeometry,
  actrCreateBoxClipper
} from '../src/util/AcTrSpatialClipUtil'

const IDENTITY = new THREE.Matrix4()

const square = (size: number, inverted = false) =>
  AcTrSpatialClipRegion.create(
    [
      { x: 0, y: 0 },
      { x: size, y: 0 },
      { x: size, y: size },
      { x: 0, y: size }
    ],
    inverted
  )!

function geometryOf(
  attributes: Record<string, [number, number[]]>,
  index?: number[]
) {
  const geometry = new THREE.BufferGeometry()
  for (const [name, [size, values]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size))
  }
  if (index) {
    geometry.setIndex(index)
  }
  return geometry
}

const segments = (geometry: THREE.BufferGeometry) =>
  new THREE.LineSegments(geometry, new THREE.LineBasicMaterial())
const mesh = (geometry: THREE.BufferGeometry) =>
  new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
const wide = (...positions: number[]) =>
  new LineSegments2(
    new LineSegmentsGeometry().setPositions(positions),
    new LineMaterial()
  )

const values = (geometry: THREE.BufferGeometry | undefined, name: string) =>
  Array.from(geometry!.getAttribute(name).array).map(
    v => Math.round(v * 1e4) / 1e4 + 0
  )

describe('actrClipDrawableGeometry', () => {
  it('cuts segments that straddle the boundary', () => {
    const source = geometryOf({
      position: [
        3,
        // inside, outside, across x = 10
        [2, 2, 0, 3, 3, 0, 20, 20, 0, 21, 21, 0, 8, 5, 0, 15, 5, 7]
      ]
    })
    const clipped = actrClipDrawableGeometry(
      segments(source),
      square(10),
      IDENTITY
    )
    expect(values(clipped, 'position')).toEqual([
      2, 2, 0, 3, 3, 0, 8, 5, 0, 10, 5, 2
    ])
    expect(clipped!.index).toBeNull()
    expect(source.getAttribute('position').count).toBe(6)
  })

  it('takes geometry as it is when all of it is visible', () => {
    const source = geometryOf({ position: [3, [2, 2, 0, 3, 3, 0]] })
    expect(
      actrClipDrawableGeometry(segments(source), square(10), IDENTITY)
    ).toBe(source)
    expect(
      actrClipDrawableGeometry(segments(source), square(10, true), IDENTITY)
    ).toBeUndefined()
  })

  it('cuts a line on a side of the boundary at the corners', () => {
    // The boundary was drawn along this line, which goes on in both directions.
    const source = geometryOf({
      position: [3, [-1e-9, -100, 0, -1e-9, 100, 0]]
    })
    const clipped = actrClipDrawableGeometry(
      segments(source),
      square(10),
      IDENTITY
    )
    expect(values(clipped, 'position')).toEqual([0, 0, 0, 0, 10, 0])
  })

  it('maps vertices to the plane of the boundary', () => {
    const source = geometryOf({ position: [3, [-5, 105, 0, 5, 105, 0]] })
    const clipped = actrClipDrawableGeometry(
      segments(source),
      square(10),
      new THREE.Matrix4().makeTranslation(0, -100, 0)
    )
    expect(values(clipped, 'position')).toEqual([0, 105, 0, 5, 105, 0])
  })

  it('interpolates vertex colours of lines and keeps their binding', () => {
    const source = geometryOf({
      position: [3, [8, 5, 0, 12, 5, 0]],
      color: [3, [1, 0, 0, 0, 0, 1]]
    })
    source.userData.vertexColorBinding = {
      isByLayerColor: false,
      isForeground: false
    }
    const clipped = actrClipDrawableGeometry(
      segments(source),
      square(10),
      IDENTITY
    )
    // Mid-edge of the red to blue segment at x = 10.
    expect(values(clipped, 'color')).toEqual([1, 0, 0, 0.5, 0, 0.5])
    expect(clipped!.userData).toEqual(source.userData)
  })

  it('goes on with the dashes of a cut line', () => {
    const source = geometryOf({ position: [3, [-6, 5, 0, 5, 5, 0]] })
    const lines = new THREE.LineSegments(
      source,
      new THREE.ShaderMaterial({
        vertexShader: 'attribute float lineDistance;'
      })
    )
    const clipped = actrClipDrawableGeometry(lines, square(10), IDENTITY)
    expect(values(clipped, 'lineDistance')).toEqual([6, 11])
    expect(source.hasAttribute('lineDistance')).toBe(false)
  })

  it('interpolates vertex colours of triangles', () => {
    const source = geometryOf({
      position: [3, [8, 4, 0, 12, 4, 0, 8, 6, 0]],
      color: [3, [1, 0, 0, 0, 0, 1, 0, 1, 0]]
    })
    const clipped = actrClipDrawableGeometry(
      mesh(source),
      square(10),
      IDENTITY
    )!
    const at = new Map<string, number[]>()
    const colors = values(clipped, 'color')
    const positions = values(clipped, 'position')
    for (let i = 0; i < positions.length; i += 3) {
      at.set(`${positions[i]},${positions[i + 1]}`, colors.slice(i, i + 3))
    }
    expect(Object.fromEntries(at)).toEqual({
      '8,4': [1, 0, 0],
      '10,4': [0.5, 0, 0.5],
      '10,5': [0, 0.5, 0.5],
      '8,6': [0, 1, 0]
    })
  })

  it('interpolates colours that are stored as bytes', () => {
    const source = geometryOf({ position: [3, [8, 5, 0, 12, 5, 0]] })
    source.setAttribute(
      'color',
      new THREE.BufferAttribute(
        new Uint8Array([250, 0, 100, 0, 240, 200]),
        3,
        true
      )
    )
    const color = actrClipDrawableGeometry(
      segments(source),
      square(10),
      IDENTITY
    )!.getAttribute('color')
    expect(color.normalized).toBe(true)
    expect(Array.from(color.array)).toEqual([250, 0, 100, 125, 120, 150])
  })

  it('keeps indexed geometry indexed and shares its vertices', () => {
    // Two triangles of a rectangle, cut in the middle.
    const source = geometryOf(
      {
        position: [3, [5, 2, 0, 15, 2, 0, 15, 4, 0, 5, 4, 0]],
        uv: [2, [0, 0, 1, 0, 1, 1, 0, 1]]
      },
      [0, 1, 2, 0, 2, 3]
    )
    const clipped = actrClipDrawableGeometry(
      mesh(source),
      square(10),
      IDENTITY
    )!
    expect(clipped.index!.count % 3).toBe(0)
    const position = clipped.getAttribute('position')
    const uv = clipped.getAttribute('uv')
    let area = 0
    const p = [0, 1, 2].map(() => new THREE.Vector3())
    for (let i = 0; i < clipped.index!.count; i += 3) {
      p.forEach((v, k) =>
        v.fromBufferAttribute(position, clipped.index!.getX(i + k))
      )
      area += new THREE.Triangle(p[0], p[1], p[2]).getArea()
    }
    expect(area).toBeCloseTo(10)
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeCloseTo((position.getX(i) - 5) / 10)
    }
    // The two corners on the left are used by both triangles.
    expect(position.count).toBeLessThan(clipped.index!.count)
  })

  it('keeps material groups', () => {
    const source = geometryOf({
      position: [3, [1, 1, 0, 2, 1, 0, 1, 2, 0, 8, 1, 0, 12, 1, 0, 8, 3, 0]]
    })
    source.addGroup(0, 3, 4)
    source.addGroup(3, 3, 5)
    const clipped = actrClipDrawableGeometry(
      mesh(source),
      square(10),
      IDENTITY
    )!
    expect(clipped.groups.map(g => g.materialIndex)).toEqual([4, 5])
    expect(clipped.groups[1].start).toBe(3)
    expect(clipped.groups[1].start + clipped.groups[1].count).toBe(
      clipped.getAttribute('position').count
    )
  })

  it('drops points outside', () => {
    const points = new THREE.Points(
      geometryOf({ position: [3, [1, 1, 0, 11, 1, 0, 10, 10, 0]] }),
      new THREE.PointsMaterial()
    )
    expect(
      values(actrClipDrawableGeometry(points, square(10), IDENTITY), 'position')
    ).toEqual([1, 1, 0, 10, 10, 0])
  })

  it('cuts wide segments with their colours', () => {
    const lines = wide(-5, 5, 0, 5, 5, 0, 20, 0, 0, 25, 0, 0)
    const colors = new THREE.InstancedInterleavedBuffer(
      new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
      6,
      1
    )
    for (const [name, offset] of [
      ['instanceColorStart', 0],
      ['instanceColorEnd', 3]
    ] as const) {
      lines.geometry.setAttribute(
        name,
        new THREE.InterleavedBufferAttribute(colors, 3, offset)
      )
    }
    // The stand-in for LineSegmentsGeometry in tests cannot measure itself.
    lines.geometry.boundingBox = new THREE.Box3(
      new THREE.Vector3(-5, 0, 0),
      new THREE.Vector3(25, 5, 0)
    )
    const clipped = actrClipDrawableGeometry(
      lines,
      square(10),
      IDENTITY
    ) as LineSegmentsGeometry
    const { instanceStart, instanceEnd, instanceColorStart } =
      clipped.attributes
    expect(clipped.instanceCount).toBe(1)
    expect(instanceStart.count).toBe(1)
    expect(instanceStart.getX(0)).toBeCloseTo(0)
    expect(instanceEnd.getX(0)).toBeCloseTo(5)
    expect(instanceColorStart.getX(0)).toBeCloseTo(0.5)
  })
})

describe('actrCreateBoxClipper', () => {
  it('narrows a box to the visible part', () => {
    const box = new THREE.Box3(
      new THREE.Vector3(-1000, -1000, 1),
      new THREE.Vector3(2000, 5, 2)
    )
    const { min, max } = actrCreateBoxClipper(square(10), IDENTITY)(box)
    expect(min.distanceTo(new THREE.Vector3(0, 0, 1))).toBeCloseTo(0)
    expect(max.distanceTo(new THREE.Vector3(10, 5, 2))).toBeCloseTo(0)
  })

  it('maps the box to the plane of the boundary and back', () => {
    const box = new THREE.Box3(
      new THREE.Vector3(95, 200, 0),
      new THREE.Vector3(300, 205, 0)
    )
    const clipped = actrCreateBoxClipper(
      square(10),
      new THREE.Matrix4().makeTranslation(-100, -200, 0)
    )(box)
    expect(clipped.min.x).toBeCloseTo(100)
    expect(clipped.max.x).toBeCloseTo(110)
    expect(clipped.max.y).toBeCloseTo(205)
  })

  it('is empty when nothing is visible', () => {
    const box = new THREE.Box3(
      new THREE.Vector3(20, 0, 0),
      new THREE.Vector3(30, 10, 0)
    )
    expect(actrCreateBoxClipper(square(10), IDENTITY)(box).isEmpty()).toBe(true)
    expect(
      actrCreateBoxClipper(square(10, true), IDENTITY)(box).max.x
    ).toBeCloseTo(30)
  })
  it('finds the bounds under a turned boundary, also of flat boxes', () => {
    const turned = actrCreateBoxClipper(
      square(10),
      new THREE.Matrix4().makeRotationZ(-Math.PI / 4)
    )
    const diamond = turned(
      new THREE.Box3(
        new THREE.Vector3(-100, -100, 0),
        new THREE.Vector3(100, 100, 0)
      )
    )
    expect(diamond.min.x).toBeCloseTo(-Math.SQRT1_2 * 10)
    expect(diamond.max.y).toBeCloseTo(Math.SQRT2 * 10)

    const upright = turned(
      new THREE.Box3(
        new THREE.Vector3(1, -100, 0),
        new THREE.Vector3(1, 100, 0)
      )
    )
    expect(upright.min.y).toBeCloseTo(1)
    expect(upright.max.y).toBeCloseTo(Math.SQRT2 * 10 - 1)
  })

  it('keeps a flat box that lies on the boundary', () => {
    const clip = actrCreateBoxClipper(square(10), IDENTITY)
    const side = clip(
      new THREE.Box3(
        new THREE.Vector3(10 + 1e-7, -5, 0),
        new THREE.Vector3(10 + 1e-7, 20, 0)
      )
    )
    expect(side.min.y).toBeCloseTo(0)
    expect(side.max.y).toBeCloseTo(10)
  })
})
