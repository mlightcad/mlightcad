import type {
  AcExHtmlEntitySlot,
  AcExHtmlLineBatch,
  AcExHtmlMeshBatch
} from '@mlightcad/cad-html-core'

const MAX_MERGED_LINE_EXTENT = 65_536

type AcExPositionedBatch = {
  layer: string
  offset: [number, number, number]
  positions: Float32Array
  renderOrder?: number
  drawOrderKeys?: Float32Array
}

function lineBatchStyleKey(batch: AcExHtmlLineBatch): string | undefined {
  const vertexCount = batch.positions.length / 3
  if (
    !Number.isInteger(vertexCount) ||
    (batch.lineWidth != null &&
      ((batch.indices?.length ?? 0) > 0 || batch.positions.length % 6 !== 0)) ||
    (batch.lineDistances && batch.lineDistances.length !== vertexCount) ||
    (batch.colors && batch.colors.length !== batch.positions.length) ||
    (batch.drawOrderKeys && batch.drawOrderKeys.length !== vertexCount)
  ) {
    return undefined
  }

  return JSON.stringify([
    batch.layer,
    batch.color,
    batch.lineWidth ?? null,
    batch.renderOrder ?? null,
    batch.excludeFromOsnap === true,
    batch.isForeground ?? null,
    batch.linePattern ?? null,
    batch.indices != null && batch.indices.length > 0,
    batch.lineDistances != null,
    batch.colors != null,
    batch.drawOrderKeys != null
  ])
}

function canMergeByStyleWithoutReordering(
  batches: readonly AcExPositionedBatch[],
  styleKeys: readonly (string | undefined)[]
): boolean {
  const ownersByRenderOrder = new Map<string, Map<number, string>>()
  for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
    const batch = batches[batchIndex]!
    const styleKey = styleKeys[batchIndex] ?? `unmerged:${batchIndex}`
    if (!batch.drawOrderKeys) return false
    const renderOrderKey = `${batch.layer}\0${batch.renderOrder ?? 0}`
    let ownersByOrderKey = ownersByRenderOrder.get(renderOrderKey)
    if (!ownersByOrderKey) {
      ownersByOrderKey = new Map()
      ownersByRenderOrder.set(renderOrderKey, ownersByOrderKey)
    }
    let previousKey: number | undefined
    for (const drawOrderKey of batch.drawOrderKeys) {
      if (drawOrderKey === previousKey) continue
      previousKey = drawOrderKey
      const owner = ownersByOrderKey.get(drawOrderKey)
      if (owner != null && owner !== styleKey) return false
      ownersByOrderKey.set(drawOrderKey, styleKey)
    }
  }
  return true
}

type LineBatchBounds = {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
}

function lineBatchBounds(
  batch: AcExPositionedBatch
): LineBatchBounds | undefined {
  if (batch.positions.length < 3) return undefined
  const [offsetX, offsetY, offsetZ] = batch.offset
  const bounds: LineBatchBounds = {
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity
  }
  for (let i = 0; i < batch.positions.length; i += 3) {
    const x = batch.positions[i]! + offsetX
    const y = batch.positions[i + 1]! + offsetY
    const z = batch.positions[i + 2]! + offsetZ
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      return undefined
    }
    bounds.minX = Math.min(bounds.minX, x)
    bounds.minY = Math.min(bounds.minY, y)
    bounds.minZ = Math.min(bounds.minZ, z)
    bounds.maxX = Math.max(bounds.maxX, x)
    bounds.maxY = Math.max(bounds.maxY, y)
    bounds.maxZ = Math.max(bounds.maxZ, z)
  }
  return bounds
}

function lineBoundsWithinMergeExtent(bounds: LineBatchBounds): boolean {
  return (
    bounds.maxX - bounds.minX <= MAX_MERGED_LINE_EXTENT &&
    bounds.maxY - bounds.minY <= MAX_MERGED_LINE_EXTENT &&
    bounds.maxZ - bounds.minZ <= MAX_MERGED_LINE_EXTENT
  )
}

function mergeLineBatchGroupWithinExtent(
  batches: readonly AcExHtmlLineBatch[]
): AcExHtmlLineBatch[] {
  if (batches.length <= 1) return [...batches]
  const result: AcExHtmlLineBatch[] = []
  let current: AcExHtmlLineBatch[] = []
  let currentBounds: LineBatchBounds | undefined

  const flush = () => {
    if (current.length === 0) return
    const merged = mergeLineBatchGroup(current)
    result.push(...(merged ? [merged] : current))
    current = []
    currentBounds = undefined
  }

  for (const batch of batches) {
    const bounds = lineBatchBounds(batch)
    if (!bounds || !lineBoundsWithinMergeExtent(bounds)) {
      flush()
      result.push(batch)
      continue
    }
    if (currentBounds) {
      const combined: LineBatchBounds = {
        minX: Math.min(currentBounds.minX, bounds.minX),
        minY: Math.min(currentBounds.minY, bounds.minY),
        minZ: Math.min(currentBounds.minZ, bounds.minZ),
        maxX: Math.max(currentBounds.maxX, bounds.maxX),
        maxY: Math.max(currentBounds.maxY, bounds.maxY),
        maxZ: Math.max(currentBounds.maxZ, bounds.maxZ)
      }
      if (!lineBoundsWithinMergeExtent(combined)) {
        flush()
      } else {
        currentBounds = combined
      }
    }
    if (!currentBounds) currentBounds = bounds
    current.push(batch)
  }
  flush()
  return result
}

function mergeLineBatchGroup(
  batches: readonly AcExHtmlLineBatch[]
): AcExHtmlLineBatch | undefined {
  if (batches.length === 1) return batches[0]

  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  let vertexCount = 0
  let indexCount = 0

  for (const batch of batches) {
    const [offsetX, offsetY, offsetZ] = batch.offset
    for (let i = 0; i < batch.positions.length; i += 3) {
      const x = batch.positions[i]! + offsetX
      const y = batch.positions[i + 1]! + offsetY
      const z = batch.positions[i + 2]! + offsetZ
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        return undefined
      }
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      minZ = Math.min(minZ, z)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
      maxZ = Math.max(maxZ, z)
    }
    vertexCount += batch.positions.length / 3
    indexCount += batch.indices?.length ?? 0
  }

  if (
    maxX - minX > MAX_MERGED_LINE_EXTENT ||
    maxY - minY > MAX_MERGED_LINE_EXTENT ||
    maxZ - minZ > MAX_MERGED_LINE_EXTENT
  ) {
    return undefined
  }

  const offset: [number, number, number] = [
    minX / 2 + maxX / 2,
    minY / 2 + maxY / 2,
    minZ / 2 + maxZ / 2
  ]
  const positions = new Float32Array(vertexCount * 3)
  const indices = indexCount > 0 ? new Uint32Array(indexCount) : undefined
  const hasDistances = batches[0]!.lineDistances != null
  const hasColors = batches[0]!.colors != null
  const hasDrawOrderKeys = batches[0]!.drawOrderKeys != null
  const lineDistances = hasDistances ? new Float32Array(vertexCount) : undefined
  const colors = hasColors ? new Float32Array(vertexCount * 3) : undefined
  const drawOrderKeys = hasDrawOrderKeys
    ? new Float32Array(vertexCount)
    : undefined
  const entitySlots: AcExHtmlEntitySlot[] = []

  let vertexStart = 0
  let indexStart = 0
  for (const batch of batches) {
    const [offsetX, offsetY, offsetZ] = batch.offset
    const batchIndexStart = indexStart
    for (let i = 0; i < batch.positions.length; i += 3) {
      positions[vertexStart * 3 + i] = batch.positions[i]! + offsetX - offset[0]
      positions[vertexStart * 3 + i + 1] =
        batch.positions[i + 1]! + offsetY - offset[1]
      positions[vertexStart * 3 + i + 2] =
        batch.positions[i + 2]! + offsetZ - offset[2]
    }

    if (indices && batch.indices) {
      for (let i = 0; i < batch.indices.length; i++) {
        indices[indexStart + i] = batch.indices[i]! + vertexStart
      }
      indexStart += batch.indices.length
    }
    if (lineDistances && batch.lineDistances) {
      lineDistances.set(batch.lineDistances, vertexStart)
    }
    if (colors && batch.colors) {
      colors.set(batch.colors, vertexStart * 3)
    }
    if (drawOrderKeys && batch.drawOrderKeys) {
      drawOrderKeys.set(batch.drawOrderKeys, vertexStart)
    }
    for (const slot of batch.entitySlots ?? []) {
      entitySlots.push({
        ...slot,
        vertexStart: slot.vertexStart + vertexStart,
        ...(slot.indexStart != null
          ? { indexStart: slot.indexStart + batchIndexStart }
          : {})
      })
    }

    vertexStart += batch.positions.length / 3
  }

  const first = batches[0]!
  return {
    layer: first.layer,
    color: first.color,
    offset,
    positions,
    ...(indices ? { indices } : {}),
    ...(lineDistances ? { lineDistances } : {}),
    ...(colors ? { colors } : {}),
    ...(drawOrderKeys ? { drawOrderKeys } : {}),
    ...(first.linePattern ? { linePattern: first.linePattern } : {}),
    ...(first.lineWidth != null ? { lineWidth: first.lineWidth } : {}),
    ...(first.renderOrder != null ? { renderOrder: first.renderOrder } : {}),
    ...(first.excludeFromOsnap ? { excludeFromOsnap: true } : {}),
    ...(first.isForeground != null ? { isForeground: first.isForeground } : {}),
    ...(entitySlots.length > 0 ? { entitySlots } : {})
  }
}

/**
 * Coalesces compatible line batches. Non-adjacent batches are merged only when
 * their per-vertex draw-order keys prove that style grouping cannot change
 * painter order. Geometry is rebased around a shared WCS origin for precision.
 */
export function acexHtmlMergeLineBatches(
  batches: readonly AcExHtmlLineBatch[]
): AcExHtmlLineBatch[] {
  const styleKeys = batches.map(lineBatchStyleKey)
  if (canMergeByStyleWithoutReordering(batches, styleKeys)) {
    const groups = new Map<string, AcExHtmlLineBatch[]>()
    for (let i = 0; i < batches.length; i++) {
      const key = styleKeys[i] ?? `unmerged:${i}`
      const group = groups.get(key)
      if (group) group.push(batches[i]!)
      else groups.set(key, [batches[i]!])
    }
    const result: AcExHtmlLineBatch[] = []
    for (const group of groups.values()) {
      result.push(...mergeLineBatchGroupWithinExtent(group))
    }
    return result
  }

  return mergeAdjacentLineBatches(batches, styleKeys)
}

function mergeAdjacentLineBatches(
  batches: readonly AcExHtmlLineBatch[],
  styleKeys: readonly (string | undefined)[]
): AcExHtmlLineBatch[] {
  const result: AcExHtmlLineBatch[] = []
  for (let start = 0; start < batches.length; ) {
    const styleKey = styleKeys[start]
    if (styleKey == null) {
      result.push(batches[start]!)
      start++
      continue
    }

    let end = start + 1
    while (end < batches.length && styleKeys[end] === styleKey) end++
    result.push(...mergeLineBatchGroupWithinExtent(batches.slice(start, end)))
    start = end
  }
  return result
}

function meshBatchStyleKey(batch: AcExHtmlMeshBatch): string | undefined {
  const vertexCount = batch.positions.length / 3
  if (
    batch.texture ||
    batch.hatchPattern ||
    (typeof batch.opacity === 'number' &&
      Number.isFinite(batch.opacity) &&
      batch.opacity < 1) ||
    !Number.isInteger(vertexCount) ||
    (batch.colors && batch.colors.length !== vertexCount * 3) ||
    (batch.gradientPositions &&
      batch.gradientPositions.length !== vertexCount * 2) ||
    (batch.uvs && batch.uvs.length !== vertexCount * 2) ||
    (batch.normals && batch.normals.length !== vertexCount * 3) ||
    (batch.drawOrderKeys && batch.drawOrderKeys.length !== vertexCount)
  ) {
    return undefined
  }

  return JSON.stringify([
    batch.layer,
    batch.color,
    batch.side ?? null,
    batch.renderOrder ?? null,
    batch.opacity ?? null,
    batch.isForeground ?? null,
    batch.points ?? false,
    batch.hatchPattern ?? null,
    batch.gradientFill ?? null,
    batch.shadeLighting ?? null,
    batch.shadeSpecular ?? false,
    batch.indices != null && batch.indices.length > 0,
    batch.colors != null,
    batch.gradientPositions != null,
    batch.uvs != null,
    batch.normals != null,
    batch.drawOrderKeys != null
  ])
}

function mergeMeshBatchGroup(
  batches: readonly AcExHtmlMeshBatch[]
): AcExHtmlMeshBatch | undefined {
  if (batches.length === 1) return batches[0]

  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  let vertexCount = 0
  let indexCount = 0
  for (const batch of batches) {
    const [offsetX, offsetY, offsetZ] = batch.offset
    for (let i = 0; i < batch.positions.length; i += 3) {
      const x = batch.positions[i]! + offsetX
      const y = batch.positions[i + 1]! + offsetY
      const z = batch.positions[i + 2]! + offsetZ
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        return undefined
      }
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      minZ = Math.min(minZ, z)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
      maxZ = Math.max(maxZ, z)
    }
    vertexCount += batch.positions.length / 3
    indexCount += batch.indices?.length ?? 0
  }

  const bounds = { minX, minY, minZ, maxX, maxY, maxZ }
  if (!lineBoundsWithinMergeExtent(bounds)) return undefined

  const offset: [number, number, number] = [
    minX / 2 + maxX / 2,
    minY / 2 + maxY / 2,
    minZ / 2 + maxZ / 2
  ]
  const positions = new Float32Array(vertexCount * 3)
  const indices = indexCount > 0 ? new Uint32Array(indexCount) : undefined
  const first = batches[0]!
  const colors =
    first.colors != null ? new Float32Array(vertexCount * 3) : undefined
  const gradientPositions =
    first.gradientPositions != null
      ? new Float32Array(vertexCount * 2)
      : undefined
  const uvs = first.uvs != null ? new Float32Array(vertexCount * 2) : undefined
  const normals =
    first.normals != null ? new Float32Array(vertexCount * 3) : undefined
  const drawOrderKeys =
    first.drawOrderKeys != null ? new Float32Array(vertexCount) : undefined
  const entitySlots: AcExHtmlEntitySlot[] = []

  let vertexStart = 0
  let indexStart = 0
  for (const batch of batches) {
    const [offsetX, offsetY, offsetZ] = batch.offset
    const batchIndexStart = indexStart
    for (let i = 0; i < batch.positions.length; i += 3) {
      positions[vertexStart * 3 + i] = batch.positions[i]! + offsetX - offset[0]
      positions[vertexStart * 3 + i + 1] =
        batch.positions[i + 1]! + offsetY - offset[1]
      positions[vertexStart * 3 + i + 2] =
        batch.positions[i + 2]! + offsetZ - offset[2]
    }
    if (indices && batch.indices) {
      for (let i = 0; i < batch.indices.length; i++) {
        indices[indexStart + i] = batch.indices[i]! + vertexStart
      }
      indexStart += batch.indices.length
    }
    if (colors && batch.colors) colors.set(batch.colors, vertexStart * 3)
    if (gradientPositions && batch.gradientPositions) {
      gradientPositions.set(batch.gradientPositions, vertexStart * 2)
    }
    if (uvs && batch.uvs) uvs.set(batch.uvs, vertexStart * 2)
    if (normals && batch.normals) normals.set(batch.normals, vertexStart * 3)
    if (drawOrderKeys && batch.drawOrderKeys) {
      drawOrderKeys.set(batch.drawOrderKeys, vertexStart)
    }
    for (const slot of batch.entitySlots ?? []) {
      entitySlots.push({
        ...slot,
        vertexStart: slot.vertexStart + vertexStart,
        ...(slot.indexStart != null
          ? { indexStart: slot.indexStart + batchIndexStart }
          : {})
      })
    }
    vertexStart += batch.positions.length / 3
  }

  return {
    layer: first.layer,
    color: first.color,
    offset,
    positions,
    ...(indices ? { indices } : {}),
    ...(colors ? { colors } : {}),
    ...(gradientPositions ? { gradientPositions } : {}),
    ...(uvs ? { uvs } : {}),
    ...(normals ? { normals } : {}),
    ...(drawOrderKeys ? { drawOrderKeys } : {}),
    ...(first.hatchPattern ? { hatchPattern: first.hatchPattern } : {}),
    ...(first.gradientFill ? { gradientFill: first.gradientFill } : {}),
    ...(first.side != null ? { side: first.side } : {}),
    ...(first.renderOrder != null ? { renderOrder: first.renderOrder } : {}),
    ...(first.points ? { points: true } : {}),
    ...(first.isForeground != null ? { isForeground: first.isForeground } : {}),
    ...(first.opacity != null ? { opacity: first.opacity } : {}),
    ...(first.shadeLighting ? { shadeLighting: first.shadeLighting } : {}),
    ...(first.shadeSpecular ? { shadeSpecular: true } : {}),
    ...(entitySlots.length > 0 ? { entitySlots } : {})
  }
}

function mergeMeshBatchGroupWithinExtent(
  batches: readonly AcExHtmlMeshBatch[]
): AcExHtmlMeshBatch[] {
  if (batches.length <= 1) return [...batches]
  const result: AcExHtmlMeshBatch[] = []
  let current: AcExHtmlMeshBatch[] = []
  let currentBounds: LineBatchBounds | undefined

  const flush = () => {
    if (current.length === 0) return
    const merged = mergeMeshBatchGroup(current)
    result.push(...(merged ? [merged] : current))
    current = []
    currentBounds = undefined
  }

  for (const batch of batches) {
    const bounds = lineBatchBounds(batch)
    if (!bounds || !lineBoundsWithinMergeExtent(bounds)) {
      flush()
      result.push(batch)
      continue
    }
    if (currentBounds) {
      const combined: LineBatchBounds = {
        minX: Math.min(currentBounds.minX, bounds.minX),
        minY: Math.min(currentBounds.minY, bounds.minY),
        minZ: Math.min(currentBounds.minZ, bounds.minZ),
        maxX: Math.max(currentBounds.maxX, bounds.maxX),
        maxY: Math.max(currentBounds.maxY, bounds.maxY),
        maxZ: Math.max(currentBounds.maxZ, bounds.maxZ)
      }
      if (!lineBoundsWithinMergeExtent(combined)) {
        flush()
      } else {
        currentBounds = combined
      }
    }
    if (!currentBounds) currentBounds = bounds
    current.push(batch)
  }
  flush()
  return result
}

/** Coalesces draw-order-safe mesh batches that share the same render material. */
export function acexHtmlMergeMeshBatches(
  batches: readonly AcExHtmlMeshBatch[]
): AcExHtmlMeshBatch[] {
  const styleKeys = batches.map(meshBatchStyleKey)
  if (canMergeByStyleWithoutReordering(batches, styleKeys)) {
    const groups = new Map<string, AcExHtmlMeshBatch[]>()
    for (let i = 0; i < batches.length; i++) {
      const key = styleKeys[i] ?? `unmerged:${i}`
      const group = groups.get(key)
      if (group) group.push(batches[i]!)
      else groups.set(key, [batches[i]!])
    }
    const result: AcExHtmlMeshBatch[] = []
    for (const group of groups.values()) {
      result.push(...mergeMeshBatchGroupWithinExtent(group))
    }
    return result
  }

  const result: AcExHtmlMeshBatch[] = []
  for (let start = 0; start < batches.length; ) {
    const styleKey = styleKeys[start]
    if (styleKey == null) {
      result.push(batches[start]!)
      start++
      continue
    }
    let end = start + 1
    while (end < batches.length && styleKeys[end] === styleKey) end++
    result.push(...mergeMeshBatchGroupWithinExtent(batches.slice(start, end)))
    start = end
  }
  return result
}
