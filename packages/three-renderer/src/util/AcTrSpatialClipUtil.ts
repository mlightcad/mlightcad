import * as THREE from 'three'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { AcTrBufferGeometryUtil } from './AcTrBufferGeometryUtil.js'
import { AcTrMaterialUtil } from './AcTrMaterialUtil.js'
import { getSceneDrawableUserData } from './AcTrObjectUserData.js'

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

const _edge = new THREE.Vector3()
const _normal = new THREE.Vector3()
const _point = new THREE.Vector3()
const _box = new THREE.Box3()
const _corner = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _invMatrix = new THREE.Matrix4()
const _normalMatrix = new THREE.Matrix3()

/**
 * Builds world-space clipping planes that keep the interior of a **convex**
 * polygon (XY). Concave polygons are only approximated by the same edge
 * planes (intersection of half-spaces = convex hull interior); prefer
 * rectangular / convex polygonal XCLIP for WebGL fidelity. PDF export uses
 * path clipping and handles concave boundaries correctly.
 *
 * When `inverted` is true, normals flip so geometry *outside* the boundary is
 * kept (XCLIP Invert clip).
 */
export function actrPlanesFromClipPolygon(
  points: AcTrSpatialClipUserData['points'],
  inverted = false
): THREE.Plane[] {
  if (points.length < 3) return []

  // Drop duplicate closing vertex.
  let count = points.length
  const first = points[0]
  const last = points[count - 1]
  if (
    first.x === last.x &&
    first.y === last.y &&
    (first.z ?? 0) === (last.z ?? 0)
  ) {
    count -= 1
  }
  if (count < 3) return []

  // Ensure CCW winding so inward normals point into the kept half-spaces.
  let area = 0
  for (let i = 0; i < count; i++) {
    const a = points[i]
    const b = points[(i + 1) % count]
    area += a.x * b.y - b.x * a.y
  }
  const ccw = area >= 0
  // Invert flips which half-space is kept (outside vs inside).
  const keepInterior = !inverted

  const planes: THREE.Plane[] = []
  for (let i = 0; i < count; i++) {
    const a = points[i]
    const b = points[(i + 1) % count]
    _edge.set(b.x - a.x, b.y - a.y, 0)
    if (_edge.lengthSq() < 1e-20) continue
    // Left of directed edge for CCW = interior.
    const inward = ccw
      ? _normal.set(-_edge.y, _edge.x, 0)
      : _normal.set(_edge.y, -_edge.x, 0)
    inward.normalize()
    if (!keepInterior) {
      _normal.negate()
    }
    _point.set(a.x, a.y, a.z ?? 0)
    planes.push(
      new THREE.Plane().setFromNormalAndCoplanarPoint(_normal, _point)
    )
  }
  return planes
}

/**
 * True when every corner of `box` lies on the discarded side of at least one
 * clip plane. For a convex keep-interior (non-inverted) that means the box is
 * entirely outside the kept region.
 */
export function actrBoxCompletelyOutsidePlanes(
  box: THREE.Box3,
  planes: THREE.Plane[]
): boolean {
  if (box.isEmpty() || planes.length === 0) return false
  const { min, max } = box
  for (const plane of planes) {
    let allOutside = true
    for (let ix = 0; ix < 2 && allOutside; ix++) {
      for (let iy = 0; iy < 2 && allOutside; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          _corner.set(
            ix ? max.x : min.x,
            iy ? max.y : min.y,
            iz ? max.z : min.z
          )
          // Kept half-space is distance >= 0 (inward normals).
          if (plane.distanceToPoint(_corner) >= -1e-9) {
            allOutside = false
            break
          }
        }
      }
    }
    if (allOutside) return true
  }
  return false
}

/**
 * True when every corner of `box` lies on the discarded side of *every* clip
 * plane. For inverted XCLIP (outward normals) that means the box lies wholly
 * inside the discarded interior.
 */
export function actrBoxCompletelyInsideAllPlanes(
  box: THREE.Box3,
  planes: THREE.Plane[]
): boolean {
  if (box.isEmpty() || planes.length === 0) return false
  const { min, max } = box
  for (const plane of planes) {
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          _corner.set(
            ix ? max.x : min.x,
            iy ? max.y : min.y,
            iz ? max.z : min.z
          )
          if (plane.distanceToPoint(_corner) >= -1e-9) {
            return false
          }
        }
      }
    }
  }
  return true
}

/**
 * Ensures a material participates in local clipping. Built-in materials do
 * this automatically; {@link THREE.ShaderMaterial} needs `clipping: true` or
 * Three.js will not bind the clippingPlanes uniform (gradient fills).
 */
export function actrEnableMaterialClipping(material: THREE.Material): void {
  const shader = material as THREE.ShaderMaterial
  if (shader.isShaderMaterial && !shader.clipping) {
    shader.clipping = true
  }
}

/**
 * Assigns world-space clipping planes onto a material (and enables shader
 * clipping when needed). Used by spatial-clip apply and by layer material
 * rebinds that would otherwise drop XCLIP planes.
 */
export function actrAssignClippingPlanesToMaterial(
  material: THREE.Material,
  planes: THREE.Plane[],
  inverted = false
): void {
  actrEnableMaterialClipping(material)
  material.clippingPlanes = planes
  material.clipIntersection = inverted
  material.clipShadows = true
  material.needsUpdate = true
}

/**
 * Per-vertex attributes carried through CPU XCLIP truncation.
 *
 * Vertex-colour materials store RGB on the geometry. CPU truncation must
 * keep those attributes so XCLIP'd fills and lines retain their display
 * colour on both dark model space and white paper layouts.
 */
interface AcTrClipAttributeSource {
  name: string
  itemSize: number
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
}

/** One clip-space vertex plus interpolated attribute tuples. */
interface AcTrClipVertex {
  position: THREE.Vector3
  attribs: number[][]
}

/**
 * Collects attributes whose vertex count matches `position` so CPU clipping
 * can interpolate them onto surviving / newly created vertices.
 */
function collectClipAttributes(
  geometry: THREE.BufferGeometry
): AcTrClipAttributeSource[] {
  const position = geometry.getAttribute('position')
  if (!position) {
    return []
  }
  const sources: AcTrClipAttributeSource[] = []
  for (const name of Object.keys(geometry.attributes)) {
    if (name === 'position') {
      continue
    }
    const attribute = geometry.getAttribute(name)
    if (!attribute || attribute.count !== position.count) {
      continue
    }
    sources.push({
      name,
      itemSize: attribute.itemSize,
      attribute
    })
  }
  return sources
}

function readClipAttribs(
  sources: AcTrClipAttributeSource[],
  index: number
): number[][] {
  return sources.map(source => {
    const values: number[] = []
    for (let i = 0; i < source.itemSize; i++) {
      values.push(source.attribute.getComponent(index, i))
    }
    return values
  })
}

function cloneClipVertex(vertex: AcTrClipVertex): AcTrClipVertex {
  return {
    position: vertex.position.clone(),
    attribs: vertex.attribs.map(values => values.slice())
  }
}

function lerpClipVertex(
  a: AcTrClipVertex,
  b: AcTrClipVertex,
  t: number
): AcTrClipVertex {
  const clamped = THREE.MathUtils.clamp(t, 0, 1)
  return {
    position: new THREE.Vector3().lerpVectors(a.position, b.position, clamped),
    attribs: a.attribs.map((values, attrIndex) =>
      values.map((value, component) => {
        const other = b.attribs[attrIndex]![component]!
        return value + (other - value) * clamped
      })
    )
  }
}

/**
 * Writes interpolated attributes and `userData` (vertex-colour binding)
 * onto a CPU-clipped geometry.
 */
function applyClippedAttributes(
  source: THREE.BufferGeometry,
  target: THREE.BufferGeometry,
  sources: AcTrClipAttributeSource[],
  vertices: AcTrClipVertex[]
): void {
  target.userData = { ...source.userData }
  for (let attrIndex = 0; attrIndex < sources.length; attrIndex++) {
    const sourceAttr = sources[attrIndex]!
    const packed = new Float32Array(vertices.length * sourceAttr.itemSize)
    for (let v = 0; v < vertices.length; v++) {
      const values = vertices[v]!.attribs[attrIndex]!
      for (let c = 0; c < sourceAttr.itemSize; c++) {
        packed[v * sourceAttr.itemSize + c] = values[c]!
      }
    }
    // `getComponent` returns denormalized values, so the clipped buffer is
    // always a plain Float32 attribute regardless of the source GPU format.
    target.setAttribute(
      sourceAttr.name,
      new THREE.BufferAttribute(packed, sourceAttr.itemSize, false)
    )
  }
}

/**
 * Clips a convex polygon against one plane, keeping the distance >= 0 side.
 * Attribute tuples on each vertex are interpolated at plane crossings.
 */
function clipPolygonByPlane(
  polygon: AcTrClipVertex[],
  plane: THREE.Plane
): AcTrClipVertex[] {
  if (polygon.length === 0) return []
  const out: AcTrClipVertex[] = []
  for (let i = 0; i < polygon.length; i++) {
    const current = polygon[i]!
    const next = polygon[(i + 1) % polygon.length]!
    const dCurrent = plane.distanceToPoint(current.position)
    const dNext = plane.distanceToPoint(next.position)
    const currentIn = dCurrent >= -1e-9
    const nextIn = dNext >= -1e-9
    if (currentIn) {
      out.push(cloneClipVertex(current))
    }
    if (currentIn !== nextIn) {
      const t = dCurrent / (dCurrent - dNext)
      out.push(lerpClipVertex(current, next, t))
    }
  }
  return out
}

/**
 * Transforms world-space clip planes into the local space of `matrixWorld`.
 */
function localPlanesFromWorld(
  matrixWorld: THREE.Matrix4,
  worldPlanes: THREE.Plane[]
): THREE.Plane[] {
  _invMatrix.copy(matrixWorld).invert()
  _normalMatrix.getNormalMatrix(_invMatrix)
  return worldPlanes.map(plane =>
    plane.clone().applyMatrix4(_invMatrix, _normalMatrix)
  )
}

/**
 * Clips one line segment to the kept side of convex local planes.
 * Returns `null` when the segment is discarded.
 */
function clipSegmentByPlanes(
  a: THREE.Vector3,
  b: THREE.Vector3,
  planes: THREE.Plane[]
): [THREE.Vector3, THREE.Vector3] | null {
  _a.copy(a)
  _b.copy(b)
  for (const plane of planes) {
    const d1 = plane.distanceToPoint(_a)
    const d2 = plane.distanceToPoint(_b)
    const in1 = d1 >= -1e-9
    const in2 = d2 >= -1e-9
    if (in1 && in2) continue
    if (!in1 && !in2) return null
    const t = d1 / (d1 - d2)
    _c.lerpVectors(_a, _b, THREE.MathUtils.clamp(t, 0, 1))
    if (in1) {
      _b.copy(_c)
    } else {
      _a.copy(_c)
    }
  }
  return [_a.clone(), _b.clone()]
}

/**
 * Clips one attributed segment, interpolating packed attributes at crossings.
 */
function clipAttributedSegmentByPlanes(
  a: AcTrClipVertex,
  b: AcTrClipVertex,
  planes: THREE.Plane[]
): [AcTrClipVertex, AcTrClipVertex] | null {
  let start = cloneClipVertex(a)
  let end = cloneClipVertex(b)
  for (const plane of planes) {
    const d1 = plane.distanceToPoint(start.position)
    const d2 = plane.distanceToPoint(end.position)
    const in1 = d1 >= -1e-9
    const in2 = d2 >= -1e-9
    if (in1 && in2) continue
    if (!in1 && !in2) return null
    const t = d1 / (d1 - d2)
    const hit = lerpClipVertex(start, end, t)
    if (in1) {
      end = hit
    } else {
      start = hit
    }
  }
  return [start, end]
}

/**
 * Clips triangle mesh geometry to the kept side of convex world-space planes.
 * Returns a new non-indexed geometry, or `null` when nothing remains.
 *
 * Used for XCLIP'd solid fills / hatch meshes so clipping survives material
 * rebinds that strip `material.clippingPlanes`. Packed vertex colours and
 * other per-vertex attributes are interpolated onto the clipped triangles.
 */
export function actrClipBufferGeometryByWorldPlanes(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  worldPlanes: THREE.Plane[]
): THREE.BufferGeometry | null {
  if (worldPlanes.length === 0) return null
  const position = geometry.getAttribute('position')
  if (!position || position.itemSize < 2 || position.count < 3) {
    return null
  }

  const localPlanes = localPlanesFromWorld(matrixWorld, worldPlanes)
  const clipAttributes = collectClipAttributes(geometry)

  const index = geometry.getIndex()
  const triCount = index ? index.count / 3 : Math.floor(position.count / 3)
  const outVertices: AcTrClipVertex[] = []

  const readVertex = (vertexIndex: number): AcTrClipVertex => {
    _a.fromBufferAttribute(position, vertexIndex)
    if (position.itemSize < 3) {
      _a.z = 0
    }
    return {
      position: _a.clone(),
      attribs: readClipAttribs(clipAttributes, vertexIndex)
    }
  }

  for (let t = 0; t < triCount; t++) {
    let i0: number
    let i1: number
    let i2: number
    if (index) {
      i0 = index.getX(t * 3)
      i1 = index.getX(t * 3 + 1)
      i2 = index.getX(t * 3 + 2)
    } else {
      i0 = t * 3
      i1 = t * 3 + 1
      i2 = t * 3 + 2
    }

    let poly: AcTrClipVertex[] = [
      readVertex(i0),
      readVertex(i1),
      readVertex(i2)
    ]
    for (const plane of localPlanes) {
      poly = clipPolygonByPlane(poly, plane)
      if (poly.length < 3) {
        poly = []
        break
      }
    }
    for (let i = 1; i < poly.length - 1; i++) {
      outVertices.push(poly[0]!, poly[i]!, poly[i + 1]!)
    }
  }

  if (outVertices.length < 3) {
    return null
  }

  const outPositions: number[] = []
  for (const vertex of outVertices) {
    outPositions.push(vertex.position.x, vertex.position.y, vertex.position.z)
  }

  const clipped = new THREE.BufferGeometry()
  clipped.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(outPositions, 3)
  )
  applyClippedAttributes(geometry, clipped, clipAttributes, outVertices)
  clipped.computeBoundingBox()
  clipped.computeBoundingSphere()
  return clipped
}

/**
 * Clips `GL_LINES` / {@link THREE.LineSegments} position pairs to world planes.
 * Returns a new non-indexed geometry, or `null` when nothing remains.
 *
 * Compacted INSERT linework (hatch-looking strokes) is often one large
 * LineSegments whose AABB straddles the XCLIP box — GPU planes alone are lost
 * on style-cache rebinds, so the geometry itself must be truncated.
 */
export function actrClipLinePositionsByWorldPlanes(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  worldPlanes: THREE.Plane[]
): THREE.BufferGeometry | null {
  if (worldPlanes.length === 0) return null
  const position = geometry.getAttribute('position')
  if (!position || position.count < 2) return null

  const localPlanes = localPlanesFromWorld(matrixWorld, worldPlanes)
  const clipAttributes = collectClipAttributes(geometry)
  const index = geometry.getIndex()
  const segCount = index
    ? Math.floor(index.count / 2)
    : Math.floor(position.count / 2)
  const outVertices: AcTrClipVertex[] = []

  const readVertex = (vertexIndex: number): AcTrClipVertex => {
    _a.fromBufferAttribute(position, vertexIndex)
    if (position.itemSize < 3) {
      _a.z = 0
    }
    return {
      position: _a.clone(),
      attribs: readClipAttribs(clipAttributes, vertexIndex)
    }
  }

  for (let s = 0; s < segCount; s++) {
    let i0: number
    let i1: number
    if (index) {
      i0 = index.getX(s * 2)
      i1 = index.getX(s * 2 + 1)
    } else {
      i0 = s * 2
      i1 = s * 2 + 1
    }
    const clipped = clipAttributedSegmentByPlanes(
      readVertex(i0),
      readVertex(i1),
      localPlanes
    )
    if (!clipped) continue
    outVertices.push(clipped[0], clipped[1])
  }

  if (outVertices.length < 2) return null

  const outPositions: number[] = []
  for (const vertex of outVertices) {
    outPositions.push(vertex.position.x, vertex.position.y, vertex.position.z)
  }

  const next = new THREE.BufferGeometry()
  next.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(outPositions, 3)
  )
  applyClippedAttributes(geometry, next, clipAttributes, outVertices)
  next.computeBoundingBox()
  next.computeBoundingSphere()
  return next
}

/**
 * Clips {@link LineSegmentsGeometry} instanceStart/End pairs to world planes.
 * Returns a new geometry, or `null` when nothing remains.
 */
export function actrClipLineSegments2ByWorldPlanes(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  worldPlanes: THREE.Plane[]
): LineSegmentsGeometry | null {
  if (worldPlanes.length === 0) return null
  const instanceStart = geometry.getAttribute('instanceStart')
  const instanceEnd = geometry.getAttribute('instanceEnd')
  if (!instanceStart || !instanceEnd || instanceStart.count < 1) {
    return null
  }

  const localPlanes = localPlanesFromWorld(matrixWorld, worldPlanes)
  const outPositions: number[] = []
  for (let i = 0; i < instanceStart.count; i++) {
    _a.fromBufferAttribute(instanceStart, i)
    _b.fromBufferAttribute(instanceEnd, i)
    const clipped = clipSegmentByPlanes(_a, _b, localPlanes)
    if (!clipped) continue
    outPositions.push(
      clipped[0].x,
      clipped[0].y,
      clipped[0].z,
      clipped[1].x,
      clipped[1].y,
      clipped[1].z
    )
  }
  if (outPositions.length < 6) return null

  const next = new LineSegmentsGeometry()
  next.setPositions(outPositions)
  next.computeBoundingBox()
  next.computeBoundingSphere()
  return next
}

function replaceDrawableGeometry(
  mesh: THREE.Mesh,
  next: THREE.BufferGeometry | null
): void {
  if (!next) {
    mesh.visible = false
    return
  }
  const drawable = getSceneDrawableUserData(mesh)
  const previous = mesh.geometry as THREE.BufferGeometry
  mesh.geometry = next
  // Never dispose a cache-template buffer — other INSERT instances alias it.
  if (!drawable.sharesTemplateGeometry && previous && previous !== next) {
    previous.dispose()
  }
  drawable.sharesTemplateGeometry = false
}

/**
 * Maps block-local clip points through `root.matrixWorld` into WCS, then:
 * - hides leaves whose world AABB lies entirely outside the clip
 * - CPU-clips triangle meshes and line geometries to the boundary (survives
 *   style-cache material rebinds that drop `clippingPlanes`)
 * - assigns GPU {@link THREE.Material.clippingPlanes} as a second line of defence
 */
export function actrApplySpatialClipToObject(
  root: THREE.Object3D,
  clip: AcTrSpatialClipUserData
): void {
  root.updateMatrixWorld(true)
  const worldPoints = clip.points.map(p => {
    const v = new THREE.Vector3(p.x, p.y, p.z ?? 0)
    v.applyMatrix4(root.matrixWorld)
    return { x: v.x, y: v.y, z: v.z }
  })
  const planes = actrPlanesFromClipPolygon(worldPoints, !!clip.inverted)
  if (planes.length === 0) return

  // Invert keeps the exterior: outward normals + clipIntersection so the
  // discarded region is the intersection of the inside half-spaces.
  const inverted = !!clip.inverted

  // Stash world planes on the clip root so layer material rebinds can restore
  // clippingPlanes after swapping style-cache materials onto unbatched leaves.
  ;(
    root.userData as {
      spatialClipWorldPlanes?: THREE.Plane[]
      spatialClipInverted?: boolean
    }
  ).spatialClipWorldPlanes = planes
  ;(root.userData as { spatialClipInverted?: boolean }).spatialClipInverted =
    inverted

  root.traverse(node => {
    if (!('material' in node) || !(node as THREE.Mesh).material) return
    const mesh = node as THREE.Mesh
    const geometry = mesh.geometry as THREE.BufferGeometry | undefined

    if (geometry) {
      if (!geometry.boundingBox) {
        geometry.computeBoundingBox()
      }
      if (geometry.boundingBox && !geometry.boundingBox.isEmpty()) {
        _box.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld)
        const discard = inverted
          ? actrBoxCompletelyInsideAllPlanes(_box, planes)
          : actrBoxCompletelyOutsidePlanes(_box, planes)
        if (discard) {
          mesh.visible = false
          return
        }
      }
    }

    // CPU geometry truncation is for the non-inverted keep-interior case.
    // Invert relies on GPU clipIntersection; complement truncation would need
    // multi-piece CSG and is not applied here (HTML exporters that ignore
    // material.clippingPlanes may still show straddling leaves).
    if (geometry && !inverted) {
      // Prefer geometry shape over duck-type flags — LineSegments2 extends Mesh
      // and also carries a `position` template used for fat-line quads; clipping
      // those quads as triangles yields an empty mesh and hides the stroke.
      const hasInstanceSegments =
        !!geometry.getAttribute('instanceStart') &&
        !!geometry.getAttribute('instanceEnd')
      const isLineSegments2 =
        hasInstanceSegments ||
        (mesh as unknown as { isLineSegments2?: boolean }).isLineSegments2 ===
          true
      const isLineSegments =
        !isLineSegments2 &&
        (mesh as unknown as { isLineSegments?: boolean }).isLineSegments ===
          true
      const isTriangleMesh =
        (mesh as THREE.Mesh).isMesh === true &&
        !isLineSegments2 &&
        !isLineSegments

      if (isLineSegments2) {
        const clipped = actrClipLineSegments2ByWorldPlanes(
          geometry,
          mesh.matrixWorld,
          planes
        )
        replaceDrawableGeometry(mesh, clipped)
        if (!mesh.visible) return
      } else if (isLineSegments) {
        // Compacted hatch-looking strokes are usually one large LineSegments.
        const clipped = actrClipLinePositionsByWorldPlanes(
          geometry,
          mesh.matrixWorld,
          planes
        )
        replaceDrawableGeometry(mesh, clipped)
        if (!mesh.visible) return
      } else if (isTriangleMesh) {
        // SOLID fills / HATCH / MPOLYGON triangle meshes.
        const clipped = actrClipBufferGeometryByWorldPlanes(
          geometry,
          mesh.matrixWorld,
          planes
        )
        replaceDrawableGeometry(mesh, clipped)
        if (!mesh.visible) return
      }
    }

    const material = mesh.material as THREE.Material | THREE.Material[]
    const cloned = AcTrMaterialUtil.cloneMaterial(material)
    const list = Array.isArray(cloned) ? cloned : [cloned]
    for (const mat of list) {
      actrAssignClippingPlanesToMaterial(mat, planes, inverted)
    }
    mesh.material = cloned
    // Re-arm lineDistance when the clipped buffer does not already carry it
    // so ByLayer dash patterns keep their cadence inside the XCLIP boundary.
    if (
      (mesh as unknown as { isLineSegments?: boolean }).isLineSegments ===
        true ||
      (mesh as unknown as { isLineSegments2?: boolean }).isLineSegments2 ===
        true
    ) {
      AcTrBufferGeometryUtil.ensureLineDistance(
        mesh.geometry as THREE.BufferGeometry,
        cloned
      )
      const line2 = mesh as unknown as {
        isLineSegments2?: boolean
        computeLineDistances?: () => void
      }
      if (
        line2.isLineSegments2 === true &&
        list.some(m => (m as { dashed?: boolean }).dashed === true) &&
        typeof line2.computeLineDistances === 'function'
      ) {
        line2.computeLineDistances()
      }
    }
    // Remember planes on the leaf so a later styleMaterialId rebind can
    // re-apply them onto the replacement material.
    ;(
      mesh.userData as {
        spatialClipWorldPlanes?: THREE.Plane[]
        spatialClipInverted?: boolean
      }
    ).spatialClipWorldPlanes = planes
    ;(mesh.userData as { spatialClipInverted?: boolean }).spatialClipInverted =
      inverted
  })
}

/**
 * World-space axis-aligned bounds of a keep-interior XCLIP polygon.
 *
 * Returns `undefined` when the clip is inverted (exterior kept — no single
 * tight AABB) or when fewer than three points remain after dropping a
 * duplicate closing vertex.
 *
 * @param clip - Block-local spatial-filter payload (`userData.spatialClip`)
 * @param localToWorld - INSERT transform (drawable `matrix` / `matrixWorld`)
 */
export function actrSpatialClipWorldAabb(
  clip: AcTrSpatialClipUserData,
  localToWorld: THREE.Matrix4
): THREE.Box3 | undefined {
  if (clip.inverted) {
    return undefined
  }
  if (!clip.points || clip.points.length < 3) {
    return undefined
  }
  let count = clip.points.length
  const first = clip.points[0]
  const last = clip.points[count - 1]
  if (
    first.x === last.x &&
    first.y === last.y &&
    (first.z ?? 0) === (last.z ?? 0)
  ) {
    count -= 1
  }
  if (count < 3) {
    return undefined
  }
  const box = new THREE.Box3()
  for (let i = 0; i < count; i++) {
    const p = clip.points[i]
    _corner.set(p.x, p.y, p.z ?? 0).applyMatrix4(localToWorld)
    box.expandByPoint(_corner)
  }
  return box.isEmpty() ? undefined : box
}

/**
 * Intersects `box` with the keep-interior XCLIP AABB in world space.
 *
 * No-op when the clip is missing, inverted, or cannot form an AABB. When the
 * geometry box and clip AABB do not overlap, `box` is replaced by the clip
 * window so framing still has a finite visible region (clip frame only).
 *
 * @returns `true` when `box` was modified
 */
export function actrIntersectBox3WithSpatialClip(
  box: THREE.Box3,
  clip: AcTrSpatialClipUserData | undefined,
  localToWorld: THREE.Matrix4
): boolean {
  if (!clip || box.isEmpty()) {
    return false
  }
  const clipBox = actrSpatialClipWorldAabb(clip, localToWorld)
  if (!clipBox) {
    return false
  }
  const minX = Math.max(box.min.x, clipBox.min.x)
  const minY = Math.max(box.min.y, clipBox.min.y)
  const minZ = Math.max(box.min.z, clipBox.min.z)
  const maxX = Math.min(box.max.x, clipBox.max.x)
  const maxY = Math.min(box.max.y, clipBox.max.y)
  const maxZ = Math.min(box.max.z, clipBox.max.z)
  if (minX > maxX || minY > maxY || minZ > maxZ) {
    box.copy(clipBox)
  } else {
    box.min.set(minX, minY, minZ)
    box.max.set(maxX, maxY, maxZ)
  }
  return true
}

/**
 * True when `root` or any descendant carries `userData.spatialClip`.
 */
export function actrEntityHasSpatialClip(root: THREE.Object3D): boolean {
  let found = false
  root.traverse(node => {
    if (found) return
    if ((node.userData as { spatialClip?: unknown }).spatialClip) {
      found = true
    }
  })
  return found
}

/**
 * Applies every `userData.spatialClip` found under `root`, mapping each clip's
 * block-local points through that node's `matrixWorld`.
 */
export function actrApplyAllSpatialClipsInWorldSpace(
  root: THREE.Object3D
): void {
  root.updateMatrixWorld(true)
  const targets: Array<{
    node: THREE.Object3D
    clip: AcTrSpatialClipUserData
  }> = []
  root.traverse(node => {
    const clip = (node.userData as { spatialClip?: AcTrSpatialClipUserData })
      .spatialClip
    if (clip?.points?.length) {
      targets.push({ node, clip })
    }
  })
  for (const { node, clip } of targets) {
    actrApplySpatialClipToObject(node, clip)
  }
}
