import {
  ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
  AcTrBatchedLine,
  AcTrBatchedLine2,
  AcTrBatchedMesh,
  AcTrBatchedPoint,
  actrGetLitMeshLighting,
  actrGetObjectDrawOrderKey,
  actrGetVertexColorBinding,
  getMaterialMetadata,
  getSceneDrawableUserData,
  isBatchGeometryActive,
  isBatchGeometryVisible,
  isHighlightCloneDrawable,
  isHighlightOverlayDescendant
} from '@mlightcad/three-renderer'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'

import {
  acexHtmlBakePlainDrawableSlice,
  acexHtmlCompactIndexedSlice,
  acexHtmlCopyFloat32Range,
  acexHtmlCopyUint32Range,
  acexHtmlExportPlainDrawableSlice,
  acexHtmlOmitNonFinitePrimitives,
  type AcExHtmlPlainDrawableSlice,
  acexHtmlReadBatchWorldOffset,
  acexHtmlRebasePlainDrawableSliceAroundCentroid
} from './AcExHtmlBatchBuffers.js'
import {
  acexHtmlEncodeTextureForExport,
  acexHtmlExportUvsForPositionSlice,
  acexHtmlIsTransparentImagePlaceholder
} from './AcExHtmlMeshTextureExport.js'
import {
  acexHtmlComputeLineDistancesForSegments,
  acexHtmlExportVertexAttributeSlice,
  acexHtmlExtractGradientFill,
  acexHtmlExtractHatchPattern,
  acexHtmlExtractLinePattern,
  acexHtmlRebaseHatchPatternToLocalOffset,
  acexHtmlTransformHatchPatternToWorldSpace
} from './AcExHtmlPatternSnapshot.js'
import type {
  AcExHtmlEntitySlot,
  AcExHtmlLineBatch,
  AcExHtmlMeshBatch
} from './AcExHtmlSnapshotTypes.js'

/** Slice of buffer geometry exported for HTML snapshot batches. */
export interface AcExHtmlBufferGeometrySlice {
  /**
   * Flat vertex positions `[x0, y0, z0, …]` honoring the geometry draw range.
   */
  positions: Float32Array
  /**
   * Optional index buffer referencing vertices in {@link AcExHtmlBufferGeometrySlice.positions}.
   */
  indices?: Uint32Array
  /**
   * Per-vertex draw-order keys aligned with
   * {@link AcExHtmlBufferGeometrySlice.positions}; omitted when all are 0.
   */
  drawOrderKeys?: Float32Array
  /** Optional mapping from packed geometry ranges to source entity ids. */
  entitySlots?: AcExHtmlEntitySlot[]
}

/** Result of {@link acexHtmlCollectBatchesFromObject3D}. */
export interface AcExHtmlCollectedBatches {
  /** Line segment batches extracted from the subtree. */
  lineBatches: AcExHtmlLineBatch[]
  /** Mesh and point batches extracted from the subtree. */
  meshBatches: AcExHtmlMeshBatch[]
}

/**
 * Options for {@link acexHtmlCollectBatchesFromObject3D}.
 *
 * When a frozen INSERT's nested geometry was bucketed onto another layer, those
 * slots are exported under the INSERT layer so the HTML layer panel can show
 * the whole reference by toggling that layer (freeze → initially invisible).
 */
export interface AcExHtmlCollectBatchesOptions {
  /** Name of the layer root being collected. */
  geometryLayerName: string
  /**
   * Include source entity ids and packed vertex/index ranges for semantic
   * sidecar association. Off by default so ordinary offline HTML stays
   * display-only and does not expose entity handles.
   */
  includeEntitySlots?: boolean
  /** INSERT object id → INSERT's own layer name. */
  insertLayerByObjectId?: ReadonlyMap<string, string>
  /** Globally frozen layer names. */
  frozenLayers?: ReadonlySet<string>
}

function attachSingleEntitySlot(
  batch: AcExHtmlLineBatch | AcExHtmlMeshBatch,
  object: THREE.Object3D,
  includeEntitySlots: boolean
): void {
  const userData = object.userData as {
    objectId?: string
    sharedInstanceObjectId?: string
  }
  const objectId = userData.objectId ?? userData.sharedInstanceObjectId
  attachEntitySlot(batch, objectId, includeEntitySlots)
}

function attachEntitySlot(
  batch: AcExHtmlLineBatch | AcExHtmlMeshBatch,
  objectId: string | undefined,
  includeEntitySlots: boolean,
  vertexStart: number = 0,
  vertexCount: number = (batch.positions.length / 3) | 0,
  indexStart: number = 0
): void {
  if (!includeEntitySlots || !objectId) return
  const indexCount = batch.indices?.length
  batch.entitySlots = [
    {
      objectId,
      vertexStart,
      vertexCount,
      ...(indexCount != null ? { indexStart, indexCount } : {})
    }
  ]
}

/**
 * Rewrites indexed entity slots so vertex ranges address the compacted export
 * buffer. Batched slots may reserve unused vertices that
 * {@link acexHtmlCompactIndexedSlice} drops from the tail.
 */
function remapIndexedEntitySlots(
  slots: readonly AcExHtmlEntitySlot[],
  indices: Uint32Array,
  vertexCount: number
): AcExHtmlEntitySlot[] {
  const result: AcExHtmlEntitySlot[] = []
  for (const slot of slots) {
    if (slot.indexStart == null || slot.indexCount == null) {
      const start = Math.max(0, Math.min(slot.vertexStart, vertexCount))
      const end = Math.max(
        start,
        Math.min(slot.vertexStart + slot.vertexCount, vertexCount)
      )
      if (end <= start) continue
      result.push({ ...slot, vertexStart: start, vertexCount: end - start })
      continue
    }

    let minVertex = Number.POSITIVE_INFINITY
    let maxVertex = Number.NEGATIVE_INFINITY
    const indexEnd = slot.indexStart + slot.indexCount
    for (let i = slot.indexStart; i < indexEnd; i++) {
      const vertex = indices[i]
      if (vertex == null || vertex >= vertexCount) continue
      minVertex = Math.min(minVertex, vertex)
      maxVertex = Math.max(maxVertex, vertex)
    }
    if (!Number.isFinite(minVertex)) continue
    result.push({
      ...slot,
      vertexStart: minVertex,
      vertexCount: maxVertex - minVertex + 1
    })
  }
  return result
}

/** Per-slot geometry range metadata from {@link AcTrBatchedExportSource}. */
type AcTrPackedGeometryInfo = {
  flags: number
  vertexStart: number
  vertexCount: number
  indexStart?: number
  indexCount?: number
  objectId?: string
  /** Vertex-colour path: slot follows ACI-7 / canvas-background flips. */
  isForeground?: boolean
}

/**
 * Clamps a draw-range start offset to a valid element index.
 *
 * @internal
 */
function clampRangeStart(start: number, total: number): number {
  if (!Number.isFinite(start) || start < 0) {
    return 0
  }
  return Math.min(Math.floor(start), total)
}

/**
 * Resolves how many elements to copy from a buffer attribute or index array.
 *
 * Three.js batched geometries use `{ start: 0, count: Infinity }` until
 * `optimize()` / `_syncDrawRange()` runs; treating that as a literal count
 * overflows JS arrays during HTML export.
 *
 * @internal
 */
function resolveRangeCount(
  drawCount: number,
  total: number,
  start: number
): number {
  const available = Math.max(0, total - start)
  if (!Number.isFinite(drawCount) || drawCount <= 0) {
    return available
  }
  return Math.min(Math.floor(drawCount), available)
}

/**
 * Extracts the actively used portion of a batched buffer geometry,
 * respecting `geometry.drawRange` when set.
 *
 * @param geometry - THREE buffer geometry (often from `AcTrBatchedLine` / `AcTrBatchedMesh`).
 * @returns Position (and optional index) arrays ready for snapshot packing.
 */
export function acexHtmlExportBufferGeometrySlice(
  geometry: THREE.BufferGeometry
): AcExHtmlBufferGeometrySlice {
  const positionAttr = geometry.getAttribute('position') as
    | THREE.BufferAttribute
    | undefined
  if (!positionAttr) {
    return { positions: new Float32Array(0) }
  }

  const drawRange = geometry.drawRange
  const array = positionAttr.array as ArrayLike<number>
  const itemSize = positionAttr.itemSize
  const indexAttr = geometry.getIndex()

  if (indexAttr) {
    const positions = acexHtmlCopyFloat32Range(
      array,
      0,
      positionAttr.count * itemSize
    )
    const indexArray = indexAttr.array
    const indexStart = clampRangeStart(drawRange.start, indexAttr.count)
    const indexCount = resolveRangeCount(
      drawRange.count,
      indexAttr.count,
      indexStart
    )
    const indices = acexHtmlCopyUint32Range(indexArray, indexStart, indexCount)
    return acexHtmlCompactIndexedSlice(positions, indices)
  }

  const vertexStart = clampRangeStart(drawRange.start, positionAttr.count)
  const vertexCount = resolveRangeCount(
    drawRange.count,
    positionAttr.count,
    vertexStart
  )
  const positions = acexHtmlCopyFloat32Range(
    array,
    vertexStart * itemSize,
    vertexCount * itemSize
  )
  return { positions }
}

/** Batched object that exposes packed geometry slot metadata for HTML export. */
type AcTrBatchedExportSource = {
  mappingStats: { count: number }
  getGeometryRangeAt(geometryId: number): AcTrPackedGeometryInfo
}

function shouldExportBatchedSlot(info: AcTrPackedGeometryInfo): boolean {
  return isBatchGeometryActive(info.flags) && isBatchGeometryVisible(info.flags)
}

function resolveExportLayerForObjectId(
  objectId: string | undefined,
  options: AcExHtmlCollectBatchesOptions | undefined
): string {
  const geometryLayer = options?.geometryLayerName ?? ''
  if (!objectId || !options?.insertLayerByObjectId || !options.frozenLayers) {
    return geometryLayer
  }
  const insertLayer = options.insertLayerByObjectId.get(objectId)
  if (
    insertLayer &&
    insertLayer !== geometryLayer &&
    options.frozenLayers.has(insertLayer)
  ) {
    return insertLayer
  }
  return geometryLayer
}

function groupSlotIdsByExportLayer(
  batch: AcTrBatchedExportSource,
  options?: AcExHtmlCollectBatchesOptions
): Map<string, number[]> {
  const groups = new Map<string, number[]>()
  const { count } = batch.mappingStats
  for (let geometryId = 0; geometryId < count; geometryId++) {
    let info: AcTrPackedGeometryInfo
    try {
      info = batch.getGeometryRangeAt(geometryId)
    } catch {
      continue
    }
    if (!shouldExportBatchedSlot(info)) {
      continue
    }
    const exportLayer = resolveExportLayerForObjectId(info.objectId, options)
    const ids = groups.get(exportLayer)
    if (ids) {
      ids.push(geometryId)
    } else {
      groups.set(exportLayer, [geometryId])
    }
  }
  return groups
}

const _vertexColor = new THREE.Color()

/**
 * True when entity colour lives in a packed `color` attribute and
 * `material.color` stays white (plain lines / solid fills).
 */
function materialUsesVertexColors(material: THREE.Material): boolean {
  return getMaterialMetadata(material).usesVertexColors === true
}

/**
 * Samples RGB from a packed vertex-colour attribute (linear float → 24-bit sRGB).
 */
function samplePackedVertexColorRgb(
  geometry: THREE.BufferGeometry,
  vertexIndex: number
): number | undefined {
  const colorAttr = geometry.getAttribute('color') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  if (!colorAttr || vertexIndex < 0 || vertexIndex >= colorAttr.count) {
    return undefined
  }
  return _vertexColor.fromBufferAttribute(colorAttr, vertexIndex).getHex()
}

/**
 * Copies the colour of one vertex. Snapshots hold it in sRGB, like the uniform
 * `color` of a batch, and geometries in the linear space of three.js.
 */
function copyVertexColor(
  colorAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertexIndex: number,
  target: Float32Array,
  offset: number
): void {
  _vertexColor
    .fromBufferAttribute(colorAttr, vertexIndex)
    .getRGB(_vertexColor, THREE.SRGBColorSpace)
  _vertexColor.toArray(target, offset)
}

/**
 * Display colour for HTML export: prefer packed vertex colour when the
 * material uses the vertex-colour batching path.
 *
 * Vertex-colour materials keep a white tint. When the packed `color`
 * attribute is missing (some SHX / MText glyph batches), the live WebGL
 * colour varying reads as black — matching absolute black / ACI-7 ink on a
 * light paper canvas. Export that black instead of the white tint.
 */
function resolveExportDisplayColor(
  material: THREE.Material,
  geometry?: THREE.BufferGeometry,
  vertexIndex = 0
): number {
  if (geometry && materialUsesVertexColors(material)) {
    const fromVertex = samplePackedVertexColorRgb(geometry, vertexIndex)
    if (fromVertex != null) {
      return fromVertex
    }
    return 0x000000
  }
  return readMaterialStyle(material).color
}

/**
 * Copies packed vertex colours so they stay aligned with an exported position
 * slice (same vertex layout as {@link acexHtmlExportActiveBatchedSlice}).
 *
 * Indexed batches compact to `0..maxIndex`; non-indexed batches concatenate the
 * same active vertex ranges used for positions. Returns `undefined` when the
 * material is not on the vertex-colour path or the attribute is missing.
 */
function exportBatchedVertexColorsForSlice(
  batch: AcTrBatchedExportSource,
  geometry: THREE.BufferGeometry,
  slice: AcExHtmlBufferGeometrySlice,
  slotIds: readonly number[],
  material: THREE.Material
): Float32Array | undefined {
  if (!materialUsesVertexColors(material)) {
    return undefined
  }
  const colorAttr = geometry.getAttribute('color') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  if (!colorAttr || colorAttr.itemSize < 3 || colorAttr.count <= 0) {
    return undefined
  }

  const expectedFloats = slice.positions.length
  if (expectedFloats < 3 || expectedFloats % 3 !== 0) {
    return undefined
  }

  const indexAttr = geometry.getIndex()
  if (indexAttr) {
    // Indexed export copies the full position buffer then trims to maxIndex+1.
    const vertexCount = (expectedFloats / 3) | 0
    if (vertexCount > colorAttr.count) {
      return undefined
    }
    const colors = new Float32Array(expectedFloats)
    for (let i = 0; i < vertexCount; i++) {
      copyVertexColor(colorAttr, i, colors, i * 3)
    }
    return colors
  }

  const ranges: Array<{ start: number; count: number }> = []
  let totalVerts = 0
  for (const geometryId of slotIds) {
    let info: AcTrPackedGeometryInfo
    try {
      info = batch.getGeometryRangeAt(geometryId)
    } catch {
      continue
    }
    if (!shouldExportBatchedSlot(info) || info.vertexCount <= 0) {
      continue
    }
    ranges.push({ start: info.vertexStart, count: info.vertexCount })
    totalVerts += info.vertexCount
  }
  if (totalVerts * 3 !== expectedFloats) {
    return undefined
  }

  const colors = new Float32Array(expectedFloats)
  let offset = 0
  for (const range of ranges) {
    for (let i = 0; i < range.count; i++) {
      copyVertexColor(colorAttr, range.start + i, colors, offset)
      offset += 3
    }
  }
  return colors
}

/**
 * Attaches a vertex-colour buffer when the material uses that path; otherwise
 * leaves `batch.color` as the uniform tint from {@link resolveExportDisplayColor}.
 */
function applyExportedVertexColors(
  target: { color: number; colors?: Float32Array },
  colors: Float32Array | undefined
): void {
  if (!colors || colors.length < 3) {
    return
  }
  target.colors = colors
  // Match live vertex-colour materials: white tint × per-vertex RGB.
  target.color = 0xffffff
}

const _meshNormal = /*@__PURE__*/ new THREE.Vector3()
const _meshNormalMatrix = /*@__PURE__*/ new THREE.Matrix3()

/**
 * Copies per-vertex normals aligned with an exported mesh position buffer and
 * rotates them by the drawable's world inverse-transpose.
 *
 * Returns `undefined` when the geometry has no normals, or when the exported
 * vertex count no longer matches (instanced expansion, non-finite packing).
 * The offline viewer then rebuilds face normals from positions.
 */
function exportMeshNormals(
  geometry: THREE.BufferGeometry,
  positions: Float32Array,
  object: THREE.Object3D
): Float32Array | undefined {
  const normalAttr = geometry.getAttribute('normal') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  if (!normalAttr || normalAttr.itemSize < 3) {
    return undefined
  }
  const vertexCount = (positions.length / 3) | 0
  const positionAttr = geometry.getAttribute('position') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  // Compact / non-finite remaps change vertex order; skip and let the viewer
  // rebuild face normals from the exported positions.
  if (
    vertexCount <= 0 ||
    !positionAttr ||
    vertexCount !== positionAttr.count ||
    vertexCount !== normalAttr.count
  ) {
    return undefined
  }

  object.updateMatrixWorld(true)
  _meshNormalMatrix.getNormalMatrix(object.matrixWorld)
  const normals = new Float32Array(vertexCount * 3)
  for (let i = 0; i < vertexCount; i++) {
    _meshNormal
      .set(normalAttr.getX(i), normalAttr.getY(i), normalAttr.getZ(i))
      .applyMatrix3(_meshNormalMatrix)
      .normalize()
    const o = i * 3
    normals[o] = _meshNormal.x
    normals[o + 1] = _meshNormal.y
    normals[o + 2] = _meshNormal.z
  }
  return normals
}

/**
 * Vertex colours for an unbatched drawable whose positions were already sliced.
 */
function exportPlainVertexColors(
  geometry: THREE.BufferGeometry,
  positions: Float32Array,
  material: THREE.Material
): Float32Array | undefined {
  if (!materialUsesVertexColors(material)) {
    return undefined
  }
  const colorAttr = geometry.getAttribute('color') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  if (!colorAttr || colorAttr.itemSize < 3) {
    return undefined
  }
  const vertexCount = (positions.length / 3) | 0
  if (vertexCount <= 0 || vertexCount > colorAttr.count) {
    return undefined
  }
  const colors = new Float32Array(vertexCount * 3)
  for (let i = 0; i < vertexCount; i++) {
    copyVertexColor(colorAttr, i, colors, i * 3)
  }
  return colors
}

/**
 * Text/point glyph batches are bucketed with `bboxIntersectionCheck` so their
 * stroke vertices are not used for CAD-style object snap.
 */
function batchedLineExcludesFromOsnap(batch: AcTrBatchedExportSource): boolean {
  const { count } = batch.mappingStats
  for (let geometryId = 0; geometryId < count; geometryId++) {
    let info: AcTrPackedGeometryInfo & { bboxIntersectionCheck?: boolean }
    try {
      info = batch.getGeometryRangeAt(geometryId) as AcTrPackedGeometryInfo & {
        bboxIntersectionCheck?: boolean
      }
    } catch {
      continue
    }
    if (!shouldExportBatchedSlot(info)) continue
    if (info.bboxIntersectionCheck) {
      return true
    }
  }
  return false
}

function drawableExcludesFromOsnap(object: THREE.Object3D): boolean {
  return getSceneDrawableUserData(object).bboxIntersectionCheck === true
}

/**
 * Exports only active geometry data from a batched line/mesh/point buffer,
 * skipping reserved padding and inactive (deleted) slots.
 *
 * @param slotIds - When set, only these geometry slot ids are exported.
 */
export function acexHtmlExportActiveBatchedSlice(
  batch: AcTrBatchedExportSource,
  geometry: THREE.BufferGeometry,
  slotIds?: readonly number[],
  includeEntitySlots: boolean = false
): AcExHtmlBufferGeometrySlice {
  const positionAttr = geometry.getAttribute('position') as
    | THREE.BufferAttribute
    | undefined
  if (!positionAttr) {
    return { positions: new Float32Array(0) }
  }

  const itemSize = positionAttr.itemSize
  const positionArray = positionAttr.array as ArrayLike<number>
  const indexAttr = geometry.getIndex()
  const slotList =
    slotIds ??
    Array.from(
      { length: batch.mappingStats.count },
      (_, geometryId) => geometryId
    )

  if (indexAttr) {
    const positions = acexHtmlCopyFloat32Range(
      positionArray,
      0,
      positionAttr.count * itemSize
    )
    const indexArray = indexAttr.array

    let totalIndices = 0
    const ranges: Array<{
      start: number
      count: number
      entitySlot?: AcExHtmlEntitySlot
    }> = []
    let packedIndexStart = 0
    for (const geometryId of slotList) {
      let info: AcTrPackedGeometryInfo
      try {
        info = batch.getGeometryRangeAt(geometryId)
      } catch {
        continue
      }
      const indexStart = info.indexStart ?? 0
      const indexCount = info.indexCount ?? 0
      if (!shouldExportBatchedSlot(info) || indexCount <= 0) {
        continue
      }
      ranges.push({
        start: indexStart,
        count: indexCount,
        ...(includeEntitySlots && info.objectId
          ? {
              entitySlot: {
                objectId: info.objectId,
                vertexStart: info.vertexStart,
                vertexCount: info.vertexCount,
                indexStart: packedIndexStart,
                indexCount
              }
            }
          : {})
      })
      packedIndexStart += indexCount
      totalIndices += indexCount
    }

    if (totalIndices === 0) {
      return { positions: new Float32Array(0) }
    }

    const activeIndices = new Uint32Array(totalIndices)
    let offset = 0
    for (const range of ranges) {
      for (let i = 0; i < range.count; i++) {
        activeIndices[offset++] = indexArray[range.start + i]!
      }
    }

    const compacted = acexHtmlCompactIndexedSlice(positions, activeIndices)
    const vertexCount = (compacted.positions.length / 3) | 0
    const result: AcExHtmlBufferGeometrySlice = withDrawOrderKeys(
      compacted,
      copyDrawOrderKeyRanges(
        geometry,
        [{ vertexStart: 0, vertexCount }],
        vertexCount
      )
    )
    const entitySlots = remapIndexedEntitySlots(
      ranges.flatMap(range => (range.entitySlot ? [range.entitySlot] : [])),
      compacted.indices,
      vertexCount
    )
    if (entitySlots.length > 0) result.entitySlots = entitySlots
    return result
  }

  let totalFloats = 0
  const ranges: Array<{
    start: number
    floatCount: number
    vertexStart: number
    vertexCount: number
    entitySlot?: AcExHtmlEntitySlot
  }> = []
  for (const geometryId of slotList) {
    let info: AcTrPackedGeometryInfo
    try {
      info = batch.getGeometryRangeAt(geometryId)
    } catch {
      continue
    }
    if (!shouldExportBatchedSlot(info) || info.vertexCount <= 0) {
      continue
    }
    const floatCount = info.vertexCount * itemSize
    ranges.push({
      start: info.vertexStart * itemSize,
      floatCount,
      vertexStart: info.vertexStart,
      vertexCount: info.vertexCount,
      ...(includeEntitySlots && info.objectId
        ? {
            entitySlot: {
              objectId: info.objectId,
              vertexStart: totalFloats / itemSize,
              vertexCount: info.vertexCount
            }
          }
        : {})
    })
    totalFloats += floatCount
  }

  if (totalFloats === 0) {
    return { positions: new Float32Array(0) }
  }

  const positions = new Float32Array(totalFloats)
  let offset = 0
  let totalVertices = 0
  if (positionArray instanceof Float32Array) {
    for (const range of ranges) {
      positions.set(
        positionArray.subarray(range.start, range.start + range.floatCount),
        offset
      )
      offset += range.floatCount
      totalVertices += range.vertexCount
    }
  } else {
    for (const range of ranges) {
      for (let i = 0; i < range.floatCount; i++) {
        positions[offset++] = positionArray[range.start + i]!
      }
      totalVertices += range.vertexCount
    }
  }

  const result: AcExHtmlBufferGeometrySlice = withDrawOrderKeys(
    { positions },
    copyDrawOrderKeyRanges(geometry, ranges, totalVertices)
  )
  const entitySlots = ranges.flatMap(range =>
    range.entitySlot ? [range.entitySlot] : []
  )
  if (entitySlots.length > 0) result.entitySlots = entitySlots
  return result
}

function appendSegmentFromAttribute(
  target: number[],
  attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  segmentIndex: number
) {
  target.push(
    attr.getX(segmentIndex),
    attr.getY(segmentIndex),
    attr.getZ(segmentIndex)
  )
}

/**
 * Extracts active wide-line segment data from a batched `LineSegments2` buffer.
 * Each segment is exported as `[startX, startY, startZ, endX, endY, endZ]`.
 */
export function acexHtmlExportActiveBatchedLine2Slice(
  batch: AcTrBatchedExportSource,
  geometry: THREE.BufferGeometry,
  slotIds?: readonly number[],
  includeEntitySlots: boolean = false
): AcExHtmlBufferGeometrySlice {
  const startAttr = geometry.getAttribute('instanceStart') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  const endAttr = geometry.getAttribute('instanceEnd') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  if (!startAttr || !endAttr) {
    return { positions: new Float32Array(0) }
  }

  const slotList =
    slotIds ??
    Array.from(
      { length: batch.mappingStats.count },
      (_, geometryId) => geometryId
    )
  const activeFloats: number[] = []
  const keyAttr = getDrawOrderKeyAttribute(geometry)
  const keys: number[] = []
  const entitySlots: AcExHtmlEntitySlot[] = []
  let anyKey = false

  for (const geometryId of slotList) {
    let info: AcTrPackedGeometryInfo
    try {
      info = batch.getGeometryRangeAt(geometryId)
    } catch {
      continue
    }
    if (!shouldExportBatchedSlot(info) || info.vertexCount <= 0) {
      continue
    }
    const vertexStart = activeFloats.length / 3
    const segmentStart = info.vertexStart
    const segmentEnd = segmentStart + info.vertexCount
    for (let segment = segmentStart; segment < segmentEnd; segment++) {
      appendSegmentFromAttribute(activeFloats, startAttr, segment)
      appendSegmentFromAttribute(activeFloats, endAttr, segment)
      const key = readDrawOrderKey(keyAttr, segment)
      if (key !== 0) anyKey = true
      keys.push(key, key)
    }
    if (includeEntitySlots && info.objectId) {
      entitySlots.push({
        objectId: info.objectId,
        vertexStart,
        vertexCount: info.vertexCount * 2
      })
    }
  }

  const result: AcExHtmlBufferGeometrySlice = withDrawOrderKeys(
    { positions: new Float32Array(activeFloats) },
    anyKey ? Float32Array.from(keys) : undefined
  )
  if (entitySlots.length > 0) result.entitySlots = entitySlots
  return result
}

function resolveLineSegments2SegmentCount(
  geometry: THREE.BufferGeometry,
  segmentCapacity: number
): number {
  const instanced = geometry as THREE.InstancedBufferGeometry
  const instanceCount = instanced.instanceCount
  if (Number.isFinite(instanceCount) && instanceCount >= 0) {
    return Math.min(Math.floor(instanceCount), segmentCapacity)
  }

  const drawRange = geometry.drawRange
  const rangeStart = clampRangeStart(drawRange.start, segmentCapacity)
  return resolveRangeCount(drawRange.count, segmentCapacity, rangeStart)
}

function exportLineSegments2Slice(
  geometry: THREE.BufferGeometry
): AcExHtmlBufferGeometrySlice {
  const startAttr = geometry.getAttribute('instanceStart') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  const endAttr = geometry.getAttribute('instanceEnd') as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined
  if (!startAttr || !endAttr || startAttr.count === 0) {
    return { positions: new Float32Array(0) }
  }

  const segmentCount = resolveLineSegments2SegmentCount(
    geometry,
    startAttr.count
  )
  if (segmentCount <= 0) {
    return { positions: new Float32Array(0) }
  }

  const activeFloats: number[] = []
  for (let segment = 0; segment < segmentCount; segment++) {
    const start = [
      startAttr.getX(segment),
      startAttr.getY(segment),
      startAttr.getZ(segment)
    ]
    const end = [
      endAttr.getX(segment),
      endAttr.getY(segment),
      endAttr.getZ(segment)
    ]
    if (!start.every(Number.isFinite) || !end.every(Number.isFinite)) {
      continue
    }
    activeFloats.push(
      start[0]!,
      start[1]!,
      start[2]!,
      end[0]!,
      end[1]!,
      end[2]!
    )
  }
  return { positions: new Float32Array(activeFloats) }
}

/**
 * Whether a drawable under `root` should be written into the snapshot.
 *
 * Inactive layouts set the layout group's `visible` flag to false while paper
 * space is showing. Export walks each layer root explicitly, so ancestors
 * outside that root must not drop geometry. Objects hidden inside the root
 * (and hidden ancestors between the drawable and the root) are still skipped.
 */
function shouldExportPlainDrawable(
  object: THREE.Object3D,
  root: THREE.Object3D
): boolean {
  let node: THREE.Object3D | null = object
  while (node && node !== root) {
    if (node.visible === false) return false
    node = node.parent
  }
  return true
}

function readLineWidth(material: THREE.Material): number | undefined {
  if (material instanceof LineMaterial) {
    return material.linewidth
  }
  return undefined
}

function readExportMaterial(object: THREE.Object3D): THREE.Material {
  if ('material' in object) {
    const originalMaterial = (
      object.userData as {
        originalMaterial?: THREE.Material | THREE.Material[]
      }
    ).originalMaterial
    const material = originalMaterial ?? object.material
    if (Array.isArray(material)) {
      return material[0]!
    }
    return material as THREE.Material
  }
  return (object as THREE.Mesh).material as THREE.Material
}

function readMaterialStyle(material: THREE.Material): {
  color: number
  layer: string
  linePattern?: ReturnType<typeof acexHtmlExtractLinePattern>
  hatchPattern?: ReturnType<typeof acexHtmlExtractHatchPattern>
  gradientFill?: ReturnType<typeof acexHtmlExtractGradientFill>
  side?: number
} {
  const meta = getMaterialMetadata(material)
  const layer = meta.layer ?? '0'
  const mat = material as THREE.MeshBasicMaterial & {
    color?: THREE.Color
  }
  let color =
    mat.color != null
      ? mat.color.getHex()
      : ((meta as { color?: number }).color ?? 0xffffff)
  const linePattern = acexHtmlExtractLinePattern(material)
  const hatchPattern = acexHtmlExtractHatchPattern(material)
  const gradientFill = acexHtmlExtractGradientFill(material)
  if (
    material instanceof THREE.ShaderMaterial ||
    material.type === 'ShaderMaterial'
  ) {
    const shaderMaterial = material as THREE.ShaderMaterial
    const shaderColor = shaderMaterial.uniforms.u_color?.value as
      | THREE.Color
      | undefined
    if (shaderColor?.getHex) {
      color = shaderColor.getHex()
    } else if (gradientFill) {
      color = gradientFill.startColor
    }
  }
  const usesCustomFillShader = !!hatchPattern || !!gradientFill
  return {
    color,
    layer,
    linePattern,
    hatchPattern,
    gradientFill,
    // Positions are exported in world space, so the side of the live material
    // no longer fits a mirrored drawable. Plain fills are double-sided too.
    side: usesCustomFillShader ? THREE.DoubleSide : undefined
  }
}

/**
 * Resolves the snapshot `renderOrder` for a drawable.
 *
 * Prefer material `drawOrder` (set even on unbatched hatch meshes) and fall
 * back to `object.renderOrder` (set on batched meshes in `AcTrBatchedGroup`).
 * `0` is omitted so the default linework tier stays compact.
 */
function resolveExportedRenderOrder(
  object: THREE.Object3D,
  material: THREE.Material
): number | undefined {
  const fromMaterial = getMaterialMetadata(material).drawOrder
  const value = fromMaterial ?? object.renderOrder
  return value === 0 ? undefined : value
}

function assignRenderOrder(
  batch: { renderOrder?: number },
  object: THREE.Object3D,
  material: THREE.Material
): void {
  const renderOrder = resolveExportedRenderOrder(object, material)
  if (renderOrder != null) {
    batch.renderOrder = renderOrder
  }
}

/**
 * True when any exported slot is ACI-7 / theme ink on the vertex-colour path.
 * Shared `vc_explicit` materials keep material `isForeground` false.
 */
function anyExportedSlotIsForeground(
  batch: AcTrBatchedExportSource,
  slotIds: readonly number[]
): boolean {
  for (const geometryId of slotIds) {
    try {
      const info = batch.getGeometryRangeAt(geometryId)
      if (shouldExportBatchedSlot(info) && info.isForeground === true) {
        return true
      }
    } catch {
      continue
    }
  }
  return false
}

/**
 * Stamps ACI-7 / foreground so HTML canvas remapping flips ink without
 * touching true-color shade vertex buffers.
 *
 * Shared `vc_explicit` fills/lines keep material `isForeground === false` and
 * store the flag per slot / geometry binding instead — OR those in so ACI-7
 * still remaps when co-batched with absolute RGB.
 */
function assignForegroundFlag(
  batch: { isForeground?: boolean },
  material: THREE.Material,
  geometry?: THREE.BufferGeometry,
  batchedSlots?: {
    batch: AcTrBatchedExportSource
    slotIds: readonly number[]
  }
): void {
  // Always stamp so export-time ink remap skips absolute / true-color batches
  // even when their vertex colours happen to be grayscale (near-black shading).
  let isForeground = getMaterialMetadata(material).isForeground === true
  if (!isForeground && batchedSlots) {
    isForeground = anyExportedSlotIsForeground(
      batchedSlots.batch,
      batchedSlots.slotIds
    )
  }
  if (!isForeground && geometry) {
    isForeground = actrGetVertexColorBinding(geometry)?.isForeground === true
  }
  batch.isForeground = isForeground
}

function assignBatchMaterialMeta(
  batch: { renderOrder?: number; isForeground?: boolean },
  object: THREE.Object3D,
  material: THREE.Material,
  geometry?: THREE.BufferGeometry,
  batchedSlots?: {
    batch: AcTrBatchedExportSource
    slotIds: readonly number[]
  }
): void {
  assignRenderOrder(batch, object, material)
  const meshGeometry =
    geometry ??
    ((object as THREE.Mesh).geometry as THREE.BufferGeometry | undefined)
  assignForegroundFlag(batch, material, meshGeometry, batchedSlots)
}

function resolveExportedHatchPattern(
  object: THREE.Object3D,
  hatchPattern: ReturnType<typeof acexHtmlExtractHatchPattern> | undefined
): ReturnType<typeof acexHtmlExtractHatchPattern> {
  if (!hatchPattern) {
    return undefined
  }
  // Prefer the clone-time world matrix (geometry may already be baked and the
  // object pose reset). Otherwise use matrixWorld so origin-shifted live
  // patterned hatches keep pattern bases in the same frame as world-baked verts.
  const bakedWorldMatrix = (object.userData as { bakedWorldMatrix?: number[] })
    .bakedWorldMatrix
  if (bakedWorldMatrix && bakedWorldMatrix.length >= 16) {
    return acexHtmlTransformHatchPatternToWorldSpace(
      hatchPattern,
      bakedWorldMatrix
    )
  }
  object.updateMatrixWorld(true)
  return acexHtmlTransformHatchPatternToWorldSpace(
    hatchPattern,
    Array.from(object.matrixWorld.elements)
  )
}

function readWorldOffset(object: THREE.Object3D): [number, number, number] {
  return acexHtmlReadBatchWorldOffset(object)
}

function exportSceneDrawableSlice(
  object: THREE.Object3D,
  slice: AcExHtmlPlainDrawableSlice,
  options: { preserveWorldSpaceForPatternFill?: boolean } = {}
): AcExHtmlBufferGeometrySlice & { offset: [number, number, number] } {
  const exported = acexHtmlExportPlainDrawableSlice(object, slice, options)
  // Unbatched leaves keep a real matrix; the key lives on the object.
  const vertexCount = (exported.slice.positions.length / 3) | 0
  return {
    positions: exported.slice.positions,
    indices: exported.slice.indices,
    ...keysField(
      constantDrawOrderKeys(vertexCount, actrGetObjectDrawOrderKey(object))
    ),
    offset: exported.offset
  }
}

type DrawOrderKeyAttribute =
  | THREE.BufferAttribute
  | THREE.InterleavedBufferAttribute

function getDrawOrderKeyAttribute(
  geometry: THREE.BufferGeometry
): DrawOrderKeyAttribute | undefined {
  return geometry.getAttribute(ACTR_DRAW_ORDER_KEY_ATTRIBUTE) as
    | DrawOrderKeyAttribute
    | undefined
}

function readDrawOrderKey(
  attr: DrawOrderKeyAttribute | undefined,
  index: number
): number {
  if (!attr || index < 0 || index >= attr.count) {
    return 0
  }
  const key = attr.getX(index)
  return Number.isFinite(key) ? key : 0
}

function keysField(drawOrderKeys: Float32Array | undefined): {
  drawOrderKeys?: Float32Array
} {
  return drawOrderKeys ? { drawOrderKeys } : {}
}

function withDrawOrderKeys<T extends { positions: Float32Array }>(
  slice: T,
  drawOrderKeys: Float32Array | undefined
): T & { drawOrderKeys?: Float32Array } {
  return drawOrderKeys ? { ...slice, drawOrderKeys } : slice
}

/** One key per vertex, or `undefined` when `key` is 0 (nothing to store). */
function constantDrawOrderKeys(
  vertexCount: number,
  key: number
): Float32Array | undefined {
  if (key === 0 || vertexCount <= 0) {
    return undefined
  }
  return new Float32Array(vertexCount).fill(key)
}

/**
 * Copies the live per-vertex keys of the given batch vertex ranges, in order.
 * Returns `undefined` when the geometry has no keys or all of them are 0.
 */
function copyDrawOrderKeyRanges(
  geometry: THREE.BufferGeometry,
  ranges: ReadonlyArray<{ vertexStart: number; vertexCount: number }>,
  totalVertices: number
): Float32Array | undefined {
  const attr = getDrawOrderKeyAttribute(geometry)
  if (!attr || totalVertices <= 0) {
    return undefined
  }
  const keys = new Float32Array(totalVertices)
  let offset = 0
  let anyKey = false
  for (const range of ranges) {
    for (let i = 0; i < range.vertexCount && offset < totalVertices; i++) {
      const key = readDrawOrderKey(attr, range.vertexStart + i)
      if (key !== 0) anyKey = true
      keys[offset++] = key
    }
  }
  return anyKey ? keys : undefined
}

function instanceDrawOrderKey(
  object: InstancedExportDrawable,
  instanceIndex: number
): number {
  const attr = getDrawOrderKeyAttribute(object.geometry) as
    | THREE.InstancedBufferAttribute
    | undefined
  if (attr?.isInstancedBufferAttribute) {
    return readDrawOrderKey(attr, instanceIndex)
  }
  return actrGetObjectDrawOrderKey(object)
}

function withTriangleIndices(
  slice: AcExHtmlBufferGeometrySlice
): AcExHtmlBufferGeometrySlice {
  if (slice.indices && slice.indices.length >= 3) {
    return slice
  }
  const vertexCount = (slice.positions.length / 3) | 0
  if (vertexCount < 3 || vertexCount % 3 !== 0) {
    return slice
  }
  const indices = new Uint32Array(vertexCount)
  for (let i = 0; i < vertexCount; i++) {
    indices[i] = i
  }
  return { ...slice, indices }
}

function buildMeshBatch(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  object: THREE.Object3D,
  slice: AcExHtmlBufferGeometrySlice,
  offset: [number, number, number],
  triangleList = false
): AcExHtmlMeshBatch | undefined {
  if (triangleList) {
    slice = withTriangleIndices(slice)
  }
  const style = readMaterialStyle(material)
  const worldHatchPattern = resolveExportedHatchPattern(
    object,
    style.hatchPattern
  )
  const hatchPattern = worldHatchPattern
    ? acexHtmlRebaseHatchPatternToLocalOffset(worldHatchPattern, offset)
    : undefined
  const gradientPositions = style.gradientFill
    ? acexHtmlExportVertexAttributeSlice(geometry, 'gradientPosition')
    : undefined
  // Uniform fallback when vertex colours are absent; vertex-colour materials
  // stamp `colors` + white tint after the slice is known (batched / plain).
  const color = resolveExportDisplayColor(material, geometry, 0)
  const batch: AcExHtmlMeshBatch = {
    layer: style.layer,
    color,
    offset,
    hatchPattern,
    gradientFill: style.gradientFill,
    gradientPositions,
    side: style.side,
    ...slice
  }

  const meshMaterial = material as THREE.MeshBasicMaterial
  if (meshMaterial.map) {
    const texture = acexHtmlEncodeTextureForExport(meshMaterial.map)
    const uvs = acexHtmlExportUvsForPositionSlice(geometry, slice.positions)
    if (!texture || !uvs) {
      // Prefer omitting a broken IMAGE/OLE frame over a solid white fill.
      return undefined
    }
    batch.texture = texture
    batch.uvs = uvs
    // Textured IMAGE/OLE meshes multiply by material color; keep white so the
    // PNG is shown at full intensity (matches live AcTrImage).
    batch.color = 0xffffff
    batch.side = THREE.DoubleSide
  } else {
    // Preserve translucent SOLID / hatch fills (e.g. alpha 63 / 191).
    // Textured IMAGE/OLE keep their own opacity ramp on playback.
    const opacity = readExportMeshOpacity(material)
    if (opacity != null) {
      batch.opacity = opacity
    }
  }

  assignBatchMaterialMeta(batch, object, material, geometry)
  const shadeLighting = actrGetLitMeshLighting(material)
  if (shadeLighting) {
    batch.shadeLighting = shadeLighting
    batch.shadeSpecular = material.userData.meshSpecular === true
    const normals = exportMeshNormals(geometry, batch.positions, object)
    if (normals) {
      batch.normals = normals
    }
  }
  return batch
}

/**
 * Returns material opacity when the fill is intentionally translucent;
 * `undefined` when fully opaque (omitted from the snapshot).
 */
function readExportMeshOpacity(material: THREE.Material): number | undefined {
  if (!material.transparent) {
    return undefined
  }
  const opacity = material.opacity
  if (
    typeof opacity !== 'number' ||
    !Number.isFinite(opacity) ||
    opacity >= 1
  ) {
    return undefined
  }
  return Math.max(0, Math.min(1, opacity))
}

function exportBatchedLine2(
  batch: AcTrBatchedLine2,
  options?: AcExHtmlCollectBatchesOptions
): AcExHtmlLineBatch[] {
  const groups = groupSlotIdsByExportLayer(batch, options)
  if (groups.size === 0) {
    return []
  }
  const lineWidth = readLineWidth(batch.material as THREE.Material)
  const offset = readWorldOffset(batch)
  const excludeFromOsnap = batchedLineExcludesFromOsnap(batch)
  const material = batch.material as THREE.Material
  const exported: AcExHtmlLineBatch[] = []
  for (const [layer, slotIds] of groups) {
    const slice = acexHtmlExportActiveBatchedLine2Slice(
      batch,
      batch.geometry,
      slotIds,
      options?.includeEntitySlots
    )
    if (slice.positions.length === 0) {
      continue
    }
    const lineBatch: AcExHtmlLineBatch = {
      layer,
      color: resolveExportDisplayColor(
        material,
        batch.geometry,
        firstActiveSlotVertex(batch, slotIds)
      ),
      offset,
      lineWidth,
      ...slice
    }
    if (excludeFromOsnap) {
      lineBatch.excludeFromOsnap = true
    }
    assignBatchMaterialMeta(lineBatch, batch, material, batch.geometry, {
      batch,
      slotIds
    })
    exported.push(lineBatch)
  }
  return exported
}

/**
 * First vertex index of the first active slot in `slotIds`, used when sampling
 * a display colour from a packed vertex-colour attribute.
 */
function firstActiveSlotVertex(
  batch: AcTrBatchedExportSource,
  slotIds: readonly number[]
): number {
  for (const geometryId of slotIds) {
    try {
      const info = batch.getGeometryRangeAt(geometryId)
      if (shouldExportBatchedSlot(info) && info.vertexCount > 0) {
        return info.vertexStart
      }
    } catch {
      continue
    }
  }
  return 0
}

function exportBatchedLine(
  batch: AcTrBatchedLine,
  options?: AcExHtmlCollectBatchesOptions
): AcExHtmlLineBatch[] {
  const groups = groupSlotIdsByExportLayer(batch, options)
  if (groups.size === 0) {
    return []
  }
  const material = batch.material as THREE.Material
  const { linePattern } = readMaterialStyle(material)
  const offset = readWorldOffset(batch)
  const excludeFromOsnap = batchedLineExcludesFromOsnap(batch)
  const exported: AcExHtmlLineBatch[] = []
  for (const [layer, slotIds] of groups) {
    const slice = acexHtmlExportActiveBatchedSlice(
      batch,
      batch.geometry,
      slotIds,
      options?.includeEntitySlots
    )
    if (slice.positions.length === 0) {
      continue
    }
    const lineDistances = linePattern
      ? acexHtmlComputeLineDistancesForSegments(slice.positions)
      : undefined
    const lineBatch: AcExHtmlLineBatch = {
      layer,
      color: resolveExportDisplayColor(
        material,
        batch.geometry,
        firstActiveSlotVertex(batch, slotIds)
      ),
      offset,
      linePattern,
      lineDistances,
      ...slice
    }
    applyExportedVertexColors(
      lineBatch,
      exportBatchedVertexColorsForSlice(
        batch,
        batch.geometry,
        slice,
        slotIds,
        material
      )
    )
    if (excludeFromOsnap) {
      lineBatch.excludeFromOsnap = true
    }
    assignBatchMaterialMeta(lineBatch, batch, material, batch.geometry, {
      batch,
      slotIds
    })
    exported.push(lineBatch)
  }
  return exported
}

function exportBatchedMesh(
  batch: AcTrBatchedMesh,
  options?: AcExHtmlCollectBatchesOptions
): AcExHtmlMeshBatch[] {
  const groups = groupSlotIdsByExportLayer(batch, options)
  if (groups.size === 0) {
    return []
  }
  const material = batch.material as THREE.Material
  // Missing IMAGE frames use a fully transparent solid fill for picking.
  // Unbatched leaves skip those placeholders; batched fills must too —
  // otherwise they export as opaque white quads in the offline viewer.
  if (acexHtmlIsTransparentImagePlaceholder(material)) {
    return []
  }
  const exported: AcExHtmlMeshBatch[] = []
  for (const [layer, slotIds] of groups) {
    const slice = acexHtmlExportActiveBatchedSlice(
      batch,
      batch.geometry,
      slotIds,
      options?.includeEntitySlots
    )
    if (slice.positions.length === 0) {
      continue
    }
    const mesh = buildMeshBatch(
      batch.geometry,
      material,
      batch,
      slice,
      readWorldOffset(batch),
      true
    )
    if (!mesh) {
      continue
    }
    mesh.layer = layer
    // Prefer the slot-aligned colour slice over buildMeshBatch's full-buffer
    // plain copy (indexed batches keep a large shared attribute).
    applyExportedVertexColors(
      mesh,
      exportBatchedVertexColorsForSlice(
        batch,
        batch.geometry,
        slice,
        slotIds,
        material
      )
    )
    // buildMeshBatch only saw material metadata; OR in per-slot FG bindings.
    assignForegroundFlag(mesh, material, undefined, { batch, slotIds })
    exported.push(mesh)
  }
  return exported
}

function exportBatchedPoint(
  batch: AcTrBatchedPoint,
  options?: AcExHtmlCollectBatchesOptions
): AcExHtmlMeshBatch[] {
  const groups = groupSlotIdsByExportLayer(batch, options)
  if (groups.size === 0) {
    return []
  }
  const exported: AcExHtmlMeshBatch[] = []
  for (const [layer, slotIds] of groups) {
    const slice = acexHtmlExportActiveBatchedSlice(
      batch,
      batch.geometry,
      slotIds,
      options?.includeEntitySlots
    )
    if (slice.positions.length === 0) {
      continue
    }
    const mesh = buildMeshBatch(
      batch.geometry,
      batch.material as THREE.Material,
      batch,
      slice,
      readWorldOffset(batch)
    )
    if (!mesh) {
      continue
    }
    mesh.layer = layer
    assignForegroundFlag(mesh, batch.material as THREE.Material, undefined, {
      batch,
      slotIds
    })
    exported.push({
      points: true,
      ...mesh
    })
  }
  return exported
}

/**
 * GPU-instanced block leaf produced by {@link AcTrSharedGeometryBatch}.
 * Geometry stays in template space; each INSERT is one column of `instanceMatrix`.
 */
type InstancedExportDrawable = THREE.Object3D & {
  isInstancedMesh: true
  instanceMatrix: THREE.InstancedBufferAttribute
  count: number
  geometry: THREE.BufferGeometry
}

const _instanceMatrix = /*@__PURE__*/ new THREE.Matrix4()
const _instanceWorld = /*@__PURE__*/ new THREE.Matrix4()
const _instancePose = /*@__PURE__*/ new THREE.Object3D()
_instancePose.matrixAutoUpdate = false

function isInstancedExportDrawable(
  object: THREE.Object3D
): object is InstancedExportDrawable {
  const candidate = object as Partial<InstancedExportDrawable>
  return (
    candidate.isInstancedMesh === true &&
    candidate.instanceMatrix != null &&
    typeof candidate.count === 'number' &&
    candidate.geometry != null
  )
}

/**
 * Selection overlays for shared block geometry sit in the batch, not in the
 * highlight group, so the usual overlay filters do not see them.
 *
 * Prefer {@link isHighlightCloneDrawable} (`transientHighlight`) for current
 * overlays; this keeps a back-compat path for older scenes that only set
 * `sharesTemplateGeometry` + `renderOrder`.
 */
function isSharedTemplateHighlight(object: THREE.Object3D): boolean {
  if (object.renderOrder < 10000) return false
  if ((object as { isInstancedMesh?: boolean }).isInstancedMesh === true) {
    return false
  }
  return getSceneDrawableUserData(object).sharesTemplateGeometry === true
}

/** Hidden and deleted slots are stored as a zero scale matrix. */
function isUsableInstanceMatrix(matrix: THREE.Matrix4): boolean {
  const e = matrix.elements
  for (let i = 0; i < 16; i++) {
    if (!Number.isFinite(e[i]!)) return false
  }
  const sx = Math.hypot(e[0]!, e[1]!, e[2]!)
  const sy = Math.hypot(e[4]!, e[5]!, e[6]!)
  const sz = Math.hypot(e[8]!, e[9]!, e[10]!)
  return sx + sy + sz >= 1e-8
}

/**
 * Resolves the INSERT object id for one GPU instance via the owning
 * {@link AcTrSharedGeometryBatch} parent (`getObjectIdAt`).
 */
function resolveSharedInstanceObjectId(
  object: THREE.Object3D,
  instanceIndex: number
): string | undefined {
  let current: THREE.Object3D | null = object
  while (current) {
    const getObjectIdAt = (
      current as { getObjectIdAt?: (index: number) => string | undefined }
    ).getObjectIdAt
    if (typeof getObjectIdAt === 'function') {
      return getObjectIdAt.call(current, instanceIndex)
    }
    current = current.parent
  }
  return undefined
}

/**
 * Groups visible shared-geometry instance indices by export layer, reparenting
 * frozen-INSERT instances onto the INSERT layer when needed.
 */
function groupVisibleInstancesByExportLayer(
  object: InstancedExportDrawable,
  options?: AcExHtmlCollectBatchesOptions
): Map<string, number[]> {
  object.updateMatrixWorld(true)
  const array = object.instanceMatrix.array as Float32Array
  const groups = new Map<string, number[]>()
  const fallbackLayer = options?.geometryLayerName ?? ''
  for (let i = 0; i < object.count; i++) {
    _instanceMatrix.fromArray(array, i * 16)
    if (!isUsableInstanceMatrix(_instanceMatrix)) continue
    const objectId = resolveSharedInstanceObjectId(object, i)
    const exportLayer =
      resolveExportLayerForObjectId(objectId, options) || fallbackLayer
    const ids = groups.get(exportLayer)
    if (ids) {
      ids.push(i)
    } else {
      groups.set(exportLayer, [i])
    }
  }
  return groups
}

/**
 * Max XY span (drawing units) for one HTML-exported instance cluster.
 *
 * Shared TrueType glyphs (and INSERT templates) can appear across an entire
 * survey sheet. Baking every instance into one float32 batch then centering
 * leaves title-block characters at |local| ≫ 1e4, which quantizes stroke
 * detail. Grid cells of this size keep post-rebase locals float32-safe
 * (~0.001 ulp) for glyph meshes.
 */
export const ACEX_HTML_INSTANCE_CLUSTER_SPAN = 8192

type AcExHtmlExpandedInstanceBatch = {
  slice: AcExHtmlBufferGeometrySlice
  offset: [number, number, number]
}

/**
 * Bakes selected visible instances of one shared template into one or more
 * world-space clusters, each rebased around its own centroid.
 *
 * Instances are grouped onto an XY grid of {@link ACEX_HTML_INSTANCE_CLUSTER_SPAN}
 * so TrueType mesh glyphs that share a template across a large drawing do not
 * destroy each other's float32 precision.
 *
 * @param instanceIndices - When set, only these instance slots are baked.
 */
function expandInstancedGeometry(
  object: InstancedExportDrawable,
  primitiveVertexCount: 1 | 2 | 3,
  instanceIndices?: readonly number[],
  includeEntitySlots: boolean = false
): AcExHtmlExpandedInstanceBatch[] {
  const template = acexHtmlOmitNonFinitePrimitives(
    acexHtmlExportBufferGeometrySlice(object.geometry),
    primitiveVertexCount
  )
  const floatsPerInstance = template.positions.length
  if (floatsPerInstance === 0) return []

  object.updateMatrixWorld(true)
  const array = object.instanceMatrix.array as Float32Array
  const indexCount = template.indices?.length ?? 0
  const slotList =
    instanceIndices ?? Array.from({ length: object.count }, (_, index) => index)

  const span = ACEX_HTML_INSTANCE_CLUSTER_SPAN
  const clusters = new Map<string, number[]>()
  for (const i of slotList) {
    _instanceMatrix.fromArray(array, i * 16)
    if (!isUsableInstanceMatrix(_instanceMatrix)) continue
    _instanceWorld.multiplyMatrices(object.matrixWorld, _instanceMatrix)
    const tx = _instanceWorld.elements[12]!
    const ty = _instanceWorld.elements[13]!
    const key = `${Math.floor(tx / span)}\0${Math.floor(ty / span)}`
    const group = clusters.get(key)
    if (group) {
      group.push(i)
    } else {
      clusters.set(key, [i])
    }
  }
  if (clusters.size === 0) return []

  const vertexCount = floatsPerInstance / 3
  const results: AcExHtmlExpandedInstanceBatch[] = []
  for (const group of clusters.values()) {
    const positions = new Float64Array(group.length * floatsPerInstance)
    const indices =
      template.indices != null
        ? new Uint32Array(group.length * indexCount)
        : undefined
    const keys = new Float32Array(group.length * vertexCount)
    const entitySlots: AcExHtmlEntitySlot[] = []
    let anyKey = false
    let slot = 0
    for (const i of group) {
      _instanceMatrix.fromArray(array, i * 16)
      _instanceWorld.multiplyMatrices(object.matrixWorld, _instanceMatrix)
      const baked = acexHtmlBakePlainDrawableSlice(template, _instanceWorld)
      const key = instanceDrawOrderKey(object, i)
      if (key !== 0) {
        anyKey = true
        keys.fill(key, slot * vertexCount, (slot + 1) * vertexCount)
      }
      positions.set(baked.positions, slot * floatsPerInstance)
      if (indices && baked.indices) {
        const base = slot * vertexCount
        for (let k = 0; k < baked.indices.length; k++) {
          indices[slot * indexCount + k] = baked.indices[k]! + base
        }
      }
      const objectId = includeEntitySlots
        ? resolveSharedInstanceObjectId(object, i)
        : undefined
      if (objectId) {
        entitySlots.push({
          objectId,
          vertexStart: slot * vertexCount,
          vertexCount,
          ...(indices
            ? {
                indexStart: slot * indexCount,
                indexCount
              }
            : {})
        })
      }
      slot++
    }

    const packed = {
      positions,
      indices,
      ...keysField(anyKey ? keys : undefined)
    }
    const omitted = acexHtmlOmitNonFinitePrimitives(
      packed,
      primitiveVertexCount
    )
    const rebased = acexHtmlRebasePlainDrawableSliceAroundCentroid(omitted)
    if (rebased.slice.positions.length === 0) continue
    // Dropping non-finite primitives remaps vertices, so precomputed slots
    // would no longer address the exported buffers.
    const slotsStillValid =
      omitted.positions.length === positions.length &&
      (omitted.indices?.length ?? 0) === (indices?.length ?? 0)
    const slice: AcExHtmlBufferGeometrySlice = {
      positions: rebased.slice.positions,
      indices: rebased.slice.indices,
      ...(rebased.slice.drawOrderKeys
        ? { drawOrderKeys: rebased.slice.drawOrderKeys }
        : {}),
      ...(slotsStillValid && entitySlots.length > 0 ? { entitySlots } : {})
    }
    results.push({ slice, offset: rebased.offset })
  }
  return results
}

function meshNeedsPerInstanceExport(material: THREE.Material): boolean {
  const style = readMaterialStyle(material)
  const mapped = material as THREE.MeshBasicMaterial
  return !!(style.hatchPattern || style.gradientFill || mapped.map)
}

function forEachVisibleInstanceMatrix(
  object: InstancedExportDrawable,
  visit: (matrixWorld: THREE.Matrix4, instanceIndex: number) => void,
  instanceIndices?: readonly number[]
): void {
  object.updateMatrixWorld(true)
  const array = object.instanceMatrix.array as Float32Array
  const slotList =
    instanceIndices ?? Array.from({ length: object.count }, (_, index) => index)
  for (const i of slotList) {
    _instanceMatrix.fromArray(array, i * 16)
    if (!isUsableInstanceMatrix(_instanceMatrix)) continue
    _instanceWorld.multiplyMatrices(object.matrixWorld, _instanceMatrix)
    visit(_instanceWorld, i)
  }
}

function pushInstancedLine(
  object: InstancedExportDrawable,
  lineBatches: AcExHtmlLineBatch[],
  options?: AcExHtmlCollectBatchesOptions
): void {
  const groups = groupVisibleInstancesByExportLayer(object, options)
  if (groups.size === 0) return
  const material = readExportMaterial(object)
  const { layer: materialLayer, linePattern } = readMaterialStyle(material)
  const color = resolveExportDisplayColor(material, object.geometry, 0)
  const fallbackLayer = options?.geometryLayerName || materialLayer
  const excludeFromOsnap = drawableExcludesFromOsnap(object)
  for (const [exportLayer, indices] of groups) {
    const expandedList = expandInstancedGeometry(
      object,
      2,
      indices,
      options?.includeEntitySlots === true
    )
    for (const expanded of expandedList) {
      const lineDistances = linePattern
        ? acexHtmlComputeLineDistancesForSegments(expanded.slice.positions)
        : undefined
      const exported: AcExHtmlLineBatch = {
        layer: exportLayer || fallbackLayer,
        color,
        offset: expanded.offset,
        linePattern,
        lineDistances,
        ...expanded.slice
      }
      if (excludeFromOsnap) {
        exported.excludeFromOsnap = true
      }
      assignBatchMaterialMeta(exported, object, material)
      lineBatches.push(exported)
    }
  }
}

function pushInstancedMesh(
  object: InstancedExportDrawable,
  meshBatches: AcExHtmlMeshBatch[],
  asPoints: boolean,
  options?: AcExHtmlCollectBatchesOptions
): void {
  const material = readExportMaterial(object)
  if (!asPoints && acexHtmlIsTransparentImagePlaceholder(material)) return

  const groups = groupVisibleInstancesByExportLayer(object, options)
  if (groups.size === 0) return
  const fallbackLayer =
    options?.geometryLayerName || readMaterialStyle(material).layer

  if (!asPoints && meshNeedsPerInstanceExport(material)) {
    const template = acexHtmlOmitNonFinitePrimitives(
      acexHtmlExportBufferGeometrySlice(object.geometry),
      3
    )
    if (template.positions.length === 0) return
    for (const [exportLayer, indices] of groups) {
      forEachVisibleInstanceMatrix(
        object,
        (matrixWorld, instanceIndex) => {
          const baked = acexHtmlOmitNonFinitePrimitives(
            acexHtmlBakePlainDrawableSlice(template, matrixWorld),
            3
          )
          if (baked.positions.length === 0) return
          const rebased = acexHtmlRebasePlainDrawableSliceAroundCentroid({
            ...baked,
            ...keysField(
              constantDrawOrderKeys(
                (baked.positions.length / 3) | 0,
                instanceDrawOrderKey(object, instanceIndex)
              )
            )
          })
          _instancePose.matrix.copy(matrixWorld)
          _instancePose.matrixWorld.copy(matrixWorld)
          _instancePose.matrixWorldNeedsUpdate = false
          const mesh = buildMeshBatch(
            object.geometry,
            material,
            _instancePose,
            rebased.slice,
            rebased.offset,
            true
          )
          if (mesh) {
            mesh.layer = exportLayer || fallbackLayer
            attachEntitySlot(
              mesh,
              resolveSharedInstanceObjectId(object, instanceIndex),
              options?.includeEntitySlots === true
            )
            meshBatches.push(mesh)
          }
        },
        indices
      )
    }
    return
  }

  for (const [exportLayer, indices] of groups) {
    const expandedList = expandInstancedGeometry(
      object,
      asPoints ? 1 : 3,
      indices,
      options?.includeEntitySlots === true
    )
    for (const expanded of expandedList) {
      const mesh = buildMeshBatch(
        object.geometry,
        material,
        object,
        expanded.slice,
        expanded.offset,
        !asPoints
      )
      if (!mesh) continue
      mesh.layer = exportLayer || fallbackLayer
      meshBatches.push(asPoints ? { ...mesh, points: true } : mesh)
    }
  }
}

function isExportLineSegments2(
  object: THREE.Object3D
): object is LineSegments2 {
  const candidate = object as THREE.Object3D & { isLineSegments2?: boolean }
  return (
    object instanceof LineSegments2 ||
    candidate.isLineSegments2 === true ||
    object.type === 'LineSegments2'
  )
}

function isExportLineSegments(
  object: THREE.Object3D
): object is THREE.LineSegments {
  const candidate = object as THREE.Object3D & { isLineSegments?: boolean }
  return (
    object instanceof THREE.LineSegments ||
    candidate.isLineSegments === true ||
    object.type === 'LineSegments'
  )
}

function isExportMesh(object: THREE.Object3D): object is THREE.Mesh {
  const candidate = object as THREE.Object3D & {
    isMesh?: boolean
    isInstancedMesh?: boolean
  }
  return (
    object instanceof THREE.Mesh ||
    candidate.isMesh === true ||
    candidate.isInstancedMesh === true ||
    object.type === 'Mesh'
  )
}

/**
 * Walks a THREE object subtree and collects line/mesh batches for HTML export.
 * Recognizes `AcTrBatchedLine`, `AcTrBatchedLine2`, `AcTrBatchedMesh`,
 * `AcTrBatchedPoint`, plain `THREE.LineSegments` / `LineSegments2` / `THREE.Mesh`
 * nodes, and GPU-instanced block leaves (`instanceMatrix` on lines, meshes,
 * and points).
 *
 * @param root - Layout or scene root to traverse.
 * @param options - Optional frozen-INSERT reparenting controls.
 * @returns Batches grouped by geometry kind, ready to attach to {@link AcExHtmlLayoutSnapshot}.
 */
export function acexHtmlCollectBatchesFromObject3D(
  root: THREE.Object3D,
  options?: AcExHtmlCollectBatchesOptions
): AcExHtmlCollectedBatches {
  const lineBatches: AcExHtmlLineBatch[] = []
  const meshBatches: AcExHtmlMeshBatch[] = []
  const geometryLayerName = options?.geometryLayerName ?? ''

  const resolvePlainExportLayer = (object: THREE.Object3D): string => {
    // Leaf drawables may carry objectId on userData after INSERT decompose;
    // shared fat-line instances use `sharedInstanceObjectId` (not `objectId`,
    // which {@link isHighlightCloneDrawable} would treat as a highlight clone).
    const userData = object.userData as {
      objectId?: string
      sharedInstanceObjectId?: string
    }
    const objectId = userData.objectId ?? userData.sharedInstanceObjectId
    return resolveExportLayerForObjectId(objectId, options)
  }

  root.traverse(child => {
    if (
      isHighlightOverlayDescendant(child) ||
      isHighlightCloneDrawable(child) ||
      isSharedTemplateHighlight(child)
    ) {
      return
    }
    if (isInstancedExportDrawable(child)) {
      if (!shouldExportPlainDrawable(child, root)) return
      if ((child as unknown as THREE.Points).isPoints === true) {
        pushInstancedMesh(child, meshBatches, true, options)
      } else if (isExportLineSegments(child) && !isExportLineSegments2(child)) {
        pushInstancedLine(child, lineBatches, options)
      } else if (isExportMesh(child) && !isExportLineSegments2(child)) {
        pushInstancedMesh(child, meshBatches, false, options)
      }
      return
    }
    if (child instanceof AcTrBatchedLine) {
      lineBatches.push(...exportBatchedLine(child, options))
      return
    }
    if (child instanceof AcTrBatchedLine2) {
      lineBatches.push(...exportBatchedLine2(child, options))
      return
    }
    if (child instanceof AcTrBatchedMesh) {
      meshBatches.push(...exportBatchedMesh(child, options))
      return
    }
    if (child instanceof AcTrBatchedPoint) {
      meshBatches.push(...exportBatchedPoint(child, options))
      return
    }
    if (isExportLineSegments2(child)) {
      if (!shouldExportPlainDrawable(child, root)) return
      const rawSlice = exportLineSegments2Slice(child.geometry)
      if (rawSlice.positions.length === 0) return
      const material = readExportMaterial(child)
      const color = resolveExportDisplayColor(material, child.geometry, 0)
      const { offset, ...slice } = exportSceneDrawableSlice(child, rawSlice)
      const exported: AcExHtmlLineBatch = {
        layer: resolvePlainExportLayer(child) || geometryLayerName,
        color,
        offset,
        lineWidth: readLineWidth(material),
        ...slice
      }
      applyExportedVertexColors(
        exported,
        exportPlainVertexColors(child.geometry, slice.positions, material)
      )
      if (drawableExcludesFromOsnap(child)) {
        exported.excludeFromOsnap = true
      }
      assignBatchMaterialMeta(exported, child, material, child.geometry)
      attachSingleEntitySlot(
        exported,
        child,
        options?.includeEntitySlots === true
      )
      lineBatches.push(exported)
    } else if (
      isExportLineSegments(child) &&
      !(child instanceof AcTrBatchedLine)
    ) {
      if (!shouldExportPlainDrawable(child, root)) return
      const rawSlice = acexHtmlOmitNonFinitePrimitives(
        acexHtmlExportBufferGeometrySlice(child.geometry),
        2
      )
      if (rawSlice.positions.length === 0) return
      const material = readExportMaterial(child)
      const { linePattern } = readMaterialStyle(material)
      const color = resolveExportDisplayColor(material, child.geometry, 0)
      const { offset, ...slice } = exportSceneDrawableSlice(child, rawSlice)
      const lineDistances = linePattern
        ? acexHtmlComputeLineDistancesForSegments(slice.positions)
        : undefined
      const exported: AcExHtmlLineBatch = {
        layer: resolvePlainExportLayer(child) || geometryLayerName,
        color,
        offset,
        linePattern,
        lineDistances,
        ...slice
      }
      applyExportedVertexColors(
        exported,
        exportPlainVertexColors(child.geometry, slice.positions, material)
      )
      if (drawableExcludesFromOsnap(child)) {
        exported.excludeFromOsnap = true
      }
      assignBatchMaterialMeta(exported, child, material, child.geometry)
      attachSingleEntitySlot(
        exported,
        child,
        options?.includeEntitySlots === true
      )
      lineBatches.push(exported)
    } else if (
      isExportMesh(child) &&
      !isExportLineSegments2(child) &&
      !(child instanceof AcTrBatchedMesh)
    ) {
      if (!shouldExportPlainDrawable(child, root)) return
      const material = readExportMaterial(child)
      if (acexHtmlIsTransparentImagePlaceholder(material)) return
      const rawSlice = acexHtmlOmitNonFinitePrimitives(
        acexHtmlExportBufferGeometrySlice(child.geometry),
        3
      )
      if (rawSlice.positions.length === 0) return
      // Pattern fills rebase like other meshes; hatch bases are shifted to the
      // same local offset in buildMeshBatch (world-baked verts caused blocky
      // hatch shaders at large survey coordinates).
      const { offset, ...slice } = exportSceneDrawableSlice(child, rawSlice)
      const mesh = buildMeshBatch(
        child.geometry,
        material,
        child,
        slice,
        offset,
        true
      )
      if (mesh) {
        mesh.layer = resolvePlainExportLayer(child) || geometryLayerName
        applyExportedVertexColors(
          mesh,
          exportPlainVertexColors(child.geometry, slice.positions, material)
        )
        // buildMeshBatch may have missed geometry binding on vc_explicit.
        assignForegroundFlag(mesh, material, child.geometry)
        attachSingleEntitySlot(
          mesh,
          child,
          options?.includeEntitySlots === true
        )
        meshBatches.push(mesh)
      }
    }
  })

  return { lineBatches, meshBatches }
}
