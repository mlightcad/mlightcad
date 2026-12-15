import * as THREE from 'three'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { AcTrBatchedGroup } from '../src/batch/AcTrBatchedGroup'
import {
  BATCH_ORIGIN_MIN_MERGE_OFFSET,
  batchGeometryExtent,
  canMergeIntoBatchOrigin,
  isUnboundedBatchGeometry,
  resolveBatchOriginMergeOffset,
  RTE_REBASE_THRESHOLD
} from '../src/draw/AcTrBatchDrawPolicy'
import {
  buildLineGeometry,
  buildPointGeometry
} from '../src/object/AcTrLineGeometryBuilder'

/** XLINE/RAY endpoints: data-model draws both as ±1e6 along their direction. */
const XLINE_START = { x: 10.146, y: 0.141, z: 0 }
const XLINE_END = { x: 999802, y: 20404, z: 0 }

/** Arc D6 of `makeall-plus.dwg`: r = 0.10578, 25 segments, near (12.94, 7.57). */
function smallArcPoints() {
  const cx = 12.9429
  const cy = 7.56857
  const r = 0.10578459056025166
  const start = 3.019723407739823
  const end = 6.101566090555789
  const count = 25
  const points: { x: number; y: number; z: number }[] = []
  for (let i = 0; i <= count; i++) {
    const t = start + ((end - start) * i) / count
    points.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t), z: 0 })
  }
  return points
}

/**
 * Collects the world-space X coordinates of every stored line vertex that falls
 * inside `box`, so the test can see how much precision survived rebasing into a
 * shared batch buffer.
 */
function storedXs(
  group: AcTrBatchedGroup,
  box: { minX: number; maxX: number; minY: number; maxY: number }
) {
  const xs = new Set<number>()
  group.children.forEach(child => {
    const geometry = (child as THREE.LineSegments).geometry
    const position = geometry?.getAttribute('position')
    if (!position) return
    const origin = child.position
    const array = position.array
    for (let i = 0; i < position.count; i++) {
      const x = array[i * 3] + origin.x
      const y = array[i * 3 + 1] + origin.y
      if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue
      xs.add(Math.round(x * 1e6) / 1e6)
    }
  })
  return xs
}

const ARC_BOX = { minX: 12.8, maxX: 13.1, minY: 7.45, maxY: 7.62 }

describe('batch origin precision', () => {
  it('bounds the merge offset by the incoming geometry extent', () => {
    // Unmeasurable geometry stays conservative; a zero extent means a single
    // vertex at its own origin (POINT), which has no offset to quantize.
    expect(resolveBatchOriginMergeOffset(undefined)).toBe(
      BATCH_ORIGIN_MIN_MERGE_OFFSET
    )
    expect(resolveBatchOriginMergeOffset(NaN)).toBe(
      BATCH_ORIGIN_MIN_MERGE_OFFSET
    )
    expect(resolveBatchOriginMergeOffset(0)).toBe(RTE_REBASE_THRESHOLD)
    expect(resolveBatchOriginMergeOffset(0.1)).toBe(
      BATCH_ORIGIN_MIN_MERGE_OFFSET
    )
    expect(resolveBatchOriginMergeOffset(10)).toBe(10 * 8192)
    expect(resolveBatchOriginMergeOffset(1e9)).toBe(1e6)
  })

  it('measures wide-line geometry from its instance attributes', () => {
    // LineSegmentsGeometry has no `position` attribute; before the fallback
    // every fat-line append saw extent 0 and clamped to the 1024 floor.
    const geometry = new LineSegmentsGeometry()
    geometry.setPositions([0, 0, 0, 2500, 0, 0])
    expect(batchGeometryExtent(geometry)).toBeCloseTo(2500)
    expect(batchGeometryExtent(new THREE.BufferGeometry())).toBeUndefined()
  })

  it('treats XLINE/RAY-sized extents as unbounded geometry', () => {
    expect(isUnboundedBatchGeometry(0.2115)).toBe(false)
    expect(isUnboundedBatchGeometry(50000)).toBe(false)
    // A diagonal RAY reaches ~7.07e5 on each axis; an axis-aligned XLINE 2e6.
    expect(isUnboundedBatchGeometry(707106)).toBe(true)
    expect(isUnboundedBatchGeometry(2e6)).toBe(true)
    expect(isUnboundedBatchGeometry(undefined)).toBe(false)
  })

  it('refuses a batch origin that would quantize a small curve to ~0.03 units', () => {
    // The poisoned origin produced by an XLINE sharing the same material.
    const origin = new THREE.Vector3(499906, 10202, 0)
    const arcOffset = new THREE.Vector3(12.94, 7.57, 0)
    expect(canMergeIntoBatchOrigin(origin, arcOffset)).toBe(true)
    expect(
      canMergeIntoBatchOrigin(
        origin,
        arcOffset,
        resolveBatchOriginMergeOffset(0.2115)
      )
    ).toBe(false)
  })

  it('keeps a small arc precise next to an XLINE-sized line', () => {
    const material = new THREE.LineBasicMaterial()
    const group = new AcTrBatchedGroup()

    const xline = buildLineGeometry([XLINE_START, XLINE_END], material)
    expect(xline).not.toBeNull()
    if (!xline) return
    group.appendLineGeometry(
      xline.geometry as THREE.BufferGeometry,
      material,
      xline.worldOffset,
      { objectId: 'xline' }
    )

    const arc = buildLineGeometry(smallArcPoints(), material)
    expect(arc).not.toBeNull()
    if (!arc) return
    group.appendLineGeometry(
      arc.geometry as THREE.BufferGeometry,
      material,
      arc.worldOffset,
      { objectId: 'arc' }
    )

    // 25 segments around r = 0.1058 stay distinguishable only while rebasing
    // keeps float32 exact enough; a 0.03125 grid collapses them to 8 values.
    expect(storedXs(group, ARC_BOX).size).toBeGreaterThanOrEqual(20)
  })

  it('keeps infinite lines in a batch of their own', () => {
    const material = new THREE.LineBasicMaterial()
    const group = new AcTrBatchedGroup()
    const append = (points: { x: number; y: number; z: number }[]) => {
      const built = buildLineGeometry(points, material)
      expect(built).not.toBeNull()
      if (!built) return
      group.appendLineGeometry(
        built.geometry as THREE.BufferGeometry,
        material,
        built.worldOffset,
        { objectId: 'x' }
      )
    }

    append(smallArcPoints())
    const finiteBatches = group.children.length

    // An XLINE must not pull finite geometry's batch bounds out to 1e6 ...
    append([XLINE_START, XLINE_END])
    const withXline = group.children.length
    expect(withXline).toBe(finiteBatches + 1)

    // ... but infinite lines may still share one batch with each other.
    append([
      { x: 0, y: 0, z: 0 },
      { x: 1000000, y: 0, z: 0 }
    ])
    expect(group.children.length).toBe(withXline)
  })

  it('shares one batch between infinite lines when one arrives first', () => {
    const material = new THREE.LineBasicMaterial()
    const group = new AcTrBatchedGroup()
    const append = (points: { x: number; y: number; z: number }[]) => {
      const built = buildLineGeometry(points, material)
      expect(built).not.toBeNull()
      if (!built) return
      group.appendLineGeometry(
        built.geometry as THREE.BufferGeometry,
        material,
        built.worldOffset,
        { objectId: 'x' }
      )
    }

    // The first append creates the unbounded container; it must still be
    // marked unbounded or every later XLINE would open a new one.
    append([XLINE_START, XLINE_END])
    const first = group.children.length
    append([
      { x: 0, y: 0, z: 0 },
      { x: 1000000, y: 0, z: 0 }
    ])
    expect(group.children.length).toBe(first)
  })

  it('lets points share a batch across a large site', () => {
    const material = new THREE.PointsMaterial()
    const group = new AcTrBatchedGroup()
    const append = (x: number) => {
      const built = buildPointGeometry({ x, y: 0, z: 0 }, material)
      group.appendPointGeometry(built.geometry, material, built.worldOffset, {
        objectId: `p${x}`,
        position: built.position
      })
    }

    append(0)
    const first = group.children.length
    // A POINT stores one vertex at its own origin, so a loose origin costs no
    // precision — the 1024 grid would otherwise split a survey into thousands
    // of point batches.
    append(50000)
    expect(group.children.length).toBe(first)
  })
})
