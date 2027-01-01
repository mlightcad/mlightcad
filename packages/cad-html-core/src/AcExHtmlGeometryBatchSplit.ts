/**
 * Splits oversized layer line/mesh batches so HTML package chunks stay under
 * {@link ACEX_MAX_GEOMETRY_BATCH_BYTES} and can paint progressively.
 *
 * @packageDocumentation
 */

import {
  acexHtmlEstimateLineBatchBytes,
  acexHtmlEstimateMeshBatchBytes
} from './AcExHtmlBatchBinaryCodec.js'
import { ACEX_MAX_GEOMETRY_BATCH_BYTES } from './AcExHtmlPackageTypes.js'
import type {
  AcExHtmlEntitySlot,
  AcExHtmlLineBatch,
  AcExHtmlMeshBatch
} from './AcExHtmlSnapshotTypes.js'

/** Fixed per-batch header allowance used when budgeting piece size. */
const BATCH_HEADER_BYTES = 256

/**
 * Splits one line batch into pieces that each stay near `maxBytes`.
 *
 * Small batches are returned unchanged. Indexed and non-indexed layouts are
 * both preserved; vertex attributes (`lineDistances`) are remapped with the
 * vertices they belong to.
 */
export function acexHtmlSplitLineBatch(
  batch: AcExHtmlLineBatch,
  maxBytes: number = ACEX_MAX_GEOMETRY_BATCH_BYTES
): AcExHtmlLineBatch[] {
  if (!(maxBytes > 0) || acexHtmlEstimateLineBatchBytes(batch) <= maxBytes) {
    return [batch]
  }

  if (batch.indices && batch.indices.length >= 2) {
    return splitIndexedLineBatch(batch, maxBytes)
  }
  return splitSequentialLineBatch(batch, maxBytes)
}

/**
 * Splits one mesh/point batch into pieces that each stay near `maxBytes`.
 *
 * Textured IMAGE/OLE batches are not split (the bitmap cannot be painted in
 * fragments without duplicating the texture in every chunk).
 */
export function acexHtmlSplitMeshBatch(
  batch: AcExHtmlMeshBatch,
  maxBytes: number = ACEX_MAX_GEOMETRY_BATCH_BYTES
): AcExHtmlMeshBatch[] {
  if (batch.texture) {
    return [batch]
  }
  if (!(maxBytes > 0) || acexHtmlEstimateMeshBatchBytes(batch) <= maxBytes) {
    return [batch]
  }

  if (batch.points) {
    return splitPointMeshBatch(batch, maxBytes)
  }
  if (!batch.indices || batch.indices.length < 3) {
    return splitPointOrUnindexedMeshBatch(batch, maxBytes)
  }
  return splitIndexedMeshBatch(batch, maxBytes)
}

function linePatternOverhead(batch: AcExHtmlLineBatch): number {
  return batch.linePattern ? 64 + batch.linePattern.pattern.length * 8 : 0
}

function meshStyleOverhead(batch: AcExHtmlMeshBatch): number {
  return (
    (batch.hatchPattern ? 128 : 0) +
    (batch.gradientFill ? 64 : 0) +
    (typeof batch.opacity === 'number' &&
    Number.isFinite(batch.opacity) &&
    batch.opacity < 1
      ? 4
      : 0)
  )
}

function maxPrimitivesPerPiece(
  maxBytes: number,
  extraBytes: number,
  bytesPerPrimitive: number
): number {
  const budget = maxBytes - BATCH_HEADER_BYTES - extraBytes
  if (budget < bytesPerPrimitive) {
    return 1
  }
  return Math.max(1, Math.floor(budget / bytesPerPrimitive))
}

function splitSequentialLineBatch(
  batch: AcExHtmlLineBatch,
  maxBytes: number
): AcExHtmlLineBatch[] {
  const hasDistances = (batch.lineDistances?.length ?? 0) >= 2
  const hasColors = (batch.colors?.length ?? 0) >= 6
  const hasKeys = (batch.drawOrderKeys?.length ?? 0) >= 2
  const bytesPerSegment =
    24 + (hasDistances ? 8 : 0) + (hasColors ? 24 : 0) + (hasKeys ? 8 : 0)
  const maxSegments = maxPrimitivesPerPiece(
    maxBytes,
    linePatternOverhead(batch),
    bytesPerSegment
  )
  const totalSegments = (batch.positions.length / 6) | 0
  if (totalSegments <= 1) {
    return [batch]
  }

  const pieces: AcExHtmlLineBatch[] = []
  for (let start = 0; start < totalSegments; start += maxSegments) {
    const count = Math.min(maxSegments, totalSegments - start)
    const posStart = start * 6
    const piece: AcExHtmlLineBatch = {
      layer: batch.layer,
      color: batch.color,
      offset: batch.offset,
      positions: batch.positions.slice(posStart, posStart + count * 6)
    }
    copyLineStyle(batch, piece)
    if (hasDistances && batch.lineDistances) {
      const distStart = start * 2
      piece.lineDistances = batch.lineDistances.slice(
        distStart,
        distStart + count * 2
      )
    }
    if (hasColors && batch.colors) {
      piece.colors = batch.colors.slice(posStart, posStart + count * 6)
    }
    if (hasKeys && batch.drawOrderKeys) {
      piece.drawOrderKeys = batch.drawOrderKeys.slice(
        start * 2,
        (start + count) * 2
      )
    }
    if (batch.entitySlots) {
      piece.entitySlots = sliceEntitySlotsByVertices(
        batch.entitySlots,
        start * 2,
        count * 2
      )
    }
    pieces.push(piece)
  }
  return pieces.length > 0 ? pieces : [batch]
}

function splitIndexedLineBatch(
  batch: AcExHtmlLineBatch,
  maxBytes: number
): AcExHtmlLineBatch[] {
  const indices = batch.indices!
  const hasDistances = (batch.lineDistances?.length ?? 0) > 0
  const hasColors = (batch.colors?.length ?? 0) >= 3
  const hasKeys = (batch.drawOrderKeys?.length ?? 0) > 0
  // Worst case: two unique vertices per segment (no sharing).
  const bytesPerSegment =
    24 + 8 + (hasDistances ? 8 : 0) + (hasColors ? 24 : 0) + (hasKeys ? 8 : 0)
  const maxSegments = maxPrimitivesPerPiece(
    maxBytes,
    linePatternOverhead(batch),
    bytesPerSegment
  )
  const pieces: AcExHtmlLineBatch[] = []
  for (let i = 0; i + 1 < indices.length; ) {
    const indexCount = Math.min(maxSegments * 2, indices.length - i)
    const aligned = indexCount - (indexCount % 2)
    if (aligned < 2) break
    pieces.push(remapLineSlice(batch, i, aligned))
    i += aligned
  }
  return pieces.length > 0 ? pieces : [batch]
}

function remapLineSlice(
  batch: AcExHtmlLineBatch,
  indexStart: number,
  indexCount: number
): AcExHtmlLineBatch {
  const extras: Float32Array[] = []
  const strides: number[] = []
  if (batch.lineDistances) {
    extras.push(batch.lineDistances)
    strides.push(1)
  }
  if (batch.colors) {
    extras.push(batch.colors)
    strides.push(3)
  }
  if (batch.drawOrderKeys) {
    extras.push(batch.drawOrderKeys)
    strides.push(1)
  }
  const mapped = remapIndexedVertices(
    batch.positions,
    batch.indices!.subarray(indexStart, indexStart + indexCount),
    extras,
    strides
  )
  const piece: AcExHtmlLineBatch = {
    layer: batch.layer,
    color: batch.color,
    offset: batch.offset,
    positions: mapped.positions,
    indices: mapped.indices
  }
  copyLineStyle(batch, piece)
  let attr = 0
  if (batch.lineDistances) {
    const distances = mapped.attributes[attr++]
    if (distances && distances.length > 0) {
      piece.lineDistances = distances
    }
  }
  if (batch.colors) {
    const colors = mapped.attributes[attr++]
    if (colors && colors.length > 0) {
      piece.colors = colors
    }
  }
  if (batch.drawOrderKeys) {
    const keys = mapped.attributes[attr]
    if (keys && keys.length > 0) {
      piece.drawOrderKeys = keys
    }
  }
  if (batch.entitySlots) {
    piece.entitySlots = remapEntitySlotsForIndexedSlice(
      batch.entitySlots,
      indexStart,
      indexCount,
      mapped.indices,
      mapped.vertexMap
    )
  }
  return piece
}

function splitPointMeshBatch(
  batch: AcExHtmlMeshBatch,
  maxBytes: number
): AcExHtmlMeshBatch[] {
  if (batch.indices && batch.indices.length > 0) {
    return splitIndexedPointMeshBatch(batch, maxBytes)
  }
  return splitPointOrUnindexedMeshBatch(batch, maxBytes)
}

function splitIndexedPointMeshBatch(
  batch: AcExHtmlMeshBatch,
  maxBytes: number
): AcExHtmlMeshBatch[] {
  const indices = batch.indices!
  const bytesPerPoint =
    12 +
    4 +
    (batch.uvs ? 8 : 0) +
    (batch.gradientPositions ? 8 : 0) +
    (batch.colors ? 12 : 0) +
    (batch.drawOrderKeys ? 4 : 0) +
    (batch.normals ? 12 : 0)
  const maxPoints = maxPrimitivesPerPiece(
    maxBytes,
    meshStyleOverhead(batch),
    bytesPerPoint
  )
  const pieces: AcExHtmlMeshBatch[] = []
  for (let i = 0; i < indices.length; ) {
    const count = Math.min(maxPoints, indices.length - i)
    if (count < 1) break
    pieces.push(remapMeshSlice(batch, i, count))
    i += count
  }
  return pieces.length > 0 ? pieces : [batch]
}

function splitPointOrUnindexedMeshBatch(
  batch: AcExHtmlMeshBatch,
  maxBytes: number
): AcExHtmlMeshBatch[] {
  const vertexCount = (batch.positions.length / 3) | 0
  if (vertexCount <= 1) {
    return [batch]
  }
  const bytesPerVertex =
    12 +
    (batch.uvs ? 8 : 0) +
    (batch.gradientPositions ? 8 : 0) +
    (batch.colors ? 12 : 0) +
    (batch.drawOrderKeys ? 4 : 0) +
    (batch.normals ? 12 : 0)
  const maxVertices = maxPrimitivesPerPiece(
    maxBytes,
    meshStyleOverhead(batch),
    bytesPerVertex
  )
  const group = batch.points ? 1 : 3
  const alignedMax = Math.max(group, maxVertices - (maxVertices % group))
  const pieces: AcExHtmlMeshBatch[] = []
  for (let start = 0; start < vertexCount; start += alignedMax) {
    const count = Math.min(alignedMax, vertexCount - start)
    const alignedCount = count - (count % group)
    if (alignedCount < group) break
    pieces.push(sliceMeshVertices(batch, start, alignedCount))
  }
  return pieces.length > 0 ? pieces : [batch]
}

function splitIndexedMeshBatch(
  batch: AcExHtmlMeshBatch,
  maxBytes: number
): AcExHtmlMeshBatch[] {
  const indices = batch.indices!
  const bytesPerTriangle =
    36 +
    12 +
    (batch.uvs ? 24 : 0) +
    (batch.gradientPositions ? 24 : 0) +
    (batch.colors ? 36 : 0) +
    (batch.drawOrderKeys ? 12 : 0) +
    (batch.normals ? 36 : 0)
  const maxTriangles = maxPrimitivesPerPiece(
    maxBytes,
    meshStyleOverhead(batch),
    bytesPerTriangle
  )
  const pieces: AcExHtmlMeshBatch[] = []
  for (let i = 0; i + 2 < indices.length; ) {
    const indexCount = Math.min(maxTriangles * 3, indices.length - i)
    const aligned = indexCount - (indexCount % 3)
    if (aligned < 3) break
    pieces.push(remapMeshSlice(batch, i, aligned))
    i += aligned
  }
  return pieces.length > 0 ? pieces : [batch]
}

function sliceMeshVertices(
  batch: AcExHtmlMeshBatch,
  vertexStart: number,
  vertexCount: number
): AcExHtmlMeshBatch {
  const posStart = vertexStart * 3
  const piece: AcExHtmlMeshBatch = {
    layer: batch.layer,
    color: batch.color,
    offset: batch.offset,
    positions: batch.positions.slice(posStart, posStart + vertexCount * 3)
  }
  copyMeshStyle(batch, piece)
  if (batch.uvs) {
    piece.uvs = batch.uvs.slice(
      vertexStart * 2,
      (vertexStart + vertexCount) * 2
    )
  }
  if (batch.gradientPositions) {
    piece.gradientPositions = batch.gradientPositions.slice(
      vertexStart * 2,
      (vertexStart + vertexCount) * 2
    )
  }
  if (batch.colors) {
    piece.colors = batch.colors.slice(
      vertexStart * 3,
      (vertexStart + vertexCount) * 3
    )
  }
  if (batch.drawOrderKeys) {
    piece.drawOrderKeys = batch.drawOrderKeys.slice(
      vertexStart,
      vertexStart + vertexCount
    )
  }
  if (batch.normals) {
    piece.normals = batch.normals.slice(
      vertexStart * 3,
      (vertexStart + vertexCount) * 3
    )
  }
  if (batch.entitySlots) {
    piece.entitySlots = sliceEntitySlotsByVertices(
      batch.entitySlots,
      vertexStart,
      vertexCount
    )
  }
  return piece
}

function remapMeshSlice(
  batch: AcExHtmlMeshBatch,
  indexStart: number,
  indexCount: number
): AcExHtmlMeshBatch {
  const extras: Float32Array[] = []
  const strides: number[] = []
  if (batch.uvs) {
    extras.push(batch.uvs)
    strides.push(2)
  }
  if (batch.gradientPositions) {
    extras.push(batch.gradientPositions)
    strides.push(2)
  }
  if (batch.colors) {
    extras.push(batch.colors)
    strides.push(3)
  }
  if (batch.drawOrderKeys) {
    extras.push(batch.drawOrderKeys)
    strides.push(1)
  }
  if (batch.normals) {
    extras.push(batch.normals)
    strides.push(3)
  }
  const mapped = remapIndexedVertices(
    batch.positions,
    batch.indices!.subarray(indexStart, indexStart + indexCount),
    extras,
    strides
  )
  const piece: AcExHtmlMeshBatch = {
    layer: batch.layer,
    color: batch.color,
    offset: batch.offset,
    positions: mapped.positions,
    indices: mapped.indices
  }
  copyMeshStyle(batch, piece)
  let attr = 0
  if (batch.uvs) {
    piece.uvs = mapped.attributes[attr++]
  }
  if (batch.gradientPositions) {
    piece.gradientPositions = mapped.attributes[attr++]
  }
  if (batch.colors) {
    piece.colors = mapped.attributes[attr++]
  }
  if (batch.drawOrderKeys) {
    piece.drawOrderKeys = mapped.attributes[attr++]
  }
  if (batch.normals) {
    piece.normals = mapped.attributes[attr]
  }
  if (batch.entitySlots) {
    piece.entitySlots = remapEntitySlotsForIndexedSlice(
      batch.entitySlots,
      indexStart,
      indexCount,
      mapped.indices,
      mapped.vertexMap
    )
  }
  return piece
}

function sliceEntitySlotsByVertices(
  slots: readonly AcExHtmlEntitySlot[],
  vertexStart: number,
  vertexCount: number
): AcExHtmlEntitySlot[] {
  const vertexEnd = vertexStart + vertexCount
  const result: AcExHtmlEntitySlot[] = []
  for (const slot of slots) {
    const start = Math.max(vertexStart, slot.vertexStart)
    const end = Math.min(vertexEnd, slot.vertexStart + slot.vertexCount)
    if (end <= start) continue
    result.push({
      objectId: slot.objectId,
      vertexStart: start - vertexStart,
      vertexCount: end - start
    })
  }
  return result
}

function remapEntitySlotsForIndexedSlice(
  slots: readonly AcExHtmlEntitySlot[],
  indexStart: number,
  indexCount: number,
  indices: Uint32Array,
  vertexMap: ReadonlyMap<number, number>
): AcExHtmlEntitySlot[] {
  const indexEnd = indexStart + indexCount
  const result: AcExHtmlEntitySlot[] = []
  for (const slot of slots) {
    const hasIndexRange = slot.indexStart != null && slot.indexCount != null
    const overlapStart = hasIndexRange
      ? Math.max(indexStart, slot.indexStart!)
      : indexStart
    const overlapEnd = hasIndexRange
      ? Math.min(indexEnd, slot.indexStart! + slot.indexCount!)
      : indexEnd
    if (overlapEnd <= overlapStart) continue

    let minVertex = Number.POSITIVE_INFINITY
    let maxVertex = Number.NEGATIVE_INFINITY
    if (hasIndexRange) {
      const localStart = overlapStart - indexStart
      const localEnd = overlapEnd - indexStart
      for (let i = localStart; i < localEnd; i++) {
        const vertex = indices[i]!
        minVertex = Math.min(minVertex, vertex)
        maxVertex = Math.max(maxVertex, vertex)
      }
    } else {
      const sourceEnd = slot.vertexStart + slot.vertexCount
      for (const [sourceVertex, mappedVertex] of vertexMap) {
        if (sourceVertex < slot.vertexStart || sourceVertex >= sourceEnd) {
          continue
        }
        minVertex = Math.min(minVertex, mappedVertex)
        maxVertex = Math.max(maxVertex, mappedVertex)
      }
    }
    if (!Number.isFinite(minVertex)) continue
    result.push({
      objectId: slot.objectId,
      vertexStart: minVertex,
      vertexCount: maxVertex - minVertex + 1,
      ...(hasIndexRange
        ? {
            indexStart: overlapStart - indexStart,
            indexCount: overlapEnd - overlapStart
          }
        : {})
    })
  }
  return result
}

function remapIndexedVertices(
  positions: Float32Array,
  indices: Uint32Array,
  extras: Float32Array[],
  strides: number[]
): {
  positions: Float32Array
  indices: Uint32Array
  attributes: Float32Array[]
  vertexMap: Map<number, number>
} {
  const remap = new Map<number, number>()
  const newPositions: number[] = []
  const newIndices = new Uint32Array(indices.length)
  const newExtras: number[][] = extras.map(() => [])

  for (let i = 0; i < indices.length; i++) {
    const oldIndex = indices[i]!
    let mapped = remap.get(oldIndex)
    if (mapped == null) {
      mapped = remap.size
      remap.set(oldIndex, mapped)
      const src = oldIndex * 3
      newPositions.push(
        positions[src] ?? 0,
        positions[src + 1] ?? 0,
        positions[src + 2] ?? 0
      )
      for (let a = 0; a < extras.length; a++) {
        const stride = strides[a]!
        const extra = extras[a]!
        const base = oldIndex * stride
        for (let k = 0; k < stride; k++) {
          newExtras[a]!.push(extra[base + k] ?? 0)
        }
      }
    }
    newIndices[i] = mapped
  }

  return {
    positions: Float32Array.from(newPositions),
    indices: newIndices,
    attributes: newExtras.map(values => Float32Array.from(values)),
    vertexMap: remap
  }
}

function copyLineStyle(from: AcExHtmlLineBatch, to: AcExHtmlLineBatch): void {
  if (from.linePattern) to.linePattern = from.linePattern
  if (from.lineWidth != null) to.lineWidth = from.lineWidth
  if (from.renderOrder != null) to.renderOrder = from.renderOrder
  if (from.excludeFromOsnap) to.excludeFromOsnap = true
  if (from.isForeground === true) to.isForeground = true
}

function copyMeshStyle(from: AcExHtmlMeshBatch, to: AcExHtmlMeshBatch): void {
  if (from.hatchPattern) to.hatchPattern = from.hatchPattern
  if (from.gradientFill) to.gradientFill = from.gradientFill
  if (from.side != null) to.side = from.side
  if (from.renderOrder != null) to.renderOrder = from.renderOrder
  if (from.points) to.points = true
  if (from.isForeground === true) to.isForeground = true
  if (
    typeof from.opacity === 'number' &&
    Number.isFinite(from.opacity) &&
    from.opacity < 1
  ) {
    to.opacity = Math.max(0, Math.min(1, from.opacity))
  }
  if (from.shadeLighting) {
    to.shadeLighting = from.shadeLighting
  }
  if (from.shadeSpecular === true) {
    to.shadeSpecular = true
  }
}
