import type {
  AcExHtmlBinaryReader,
  AcExHtmlBinaryWriter
} from './AcExHtmlBinaryIO.js'
import {
  ACEX_SNAPSHOT_VERSION,
  type AcExHtmlEntitySlot,
  type AcExHtmlLineBatch,
  type AcExHtmlMeshBatch
} from './AcExHtmlSnapshotTypes.js'

/** Optional line-batch feature flags (append-only; never renumber). */
export const F_LINE_INDICES = 1
export const F_LINE_PATTERN = 2
export const F_LINE_DISTANCES = 4
export const F_LINE_WIDTH = 8
export const F_LINE_RENDER_ORDER = 16
/** Text/point glyph strokes — display only; skip hybrid OSNAP. */
export const F_LINE_EXCLUDE_OSNAP = 32
/** v5: per-vertex RGB (float 0–1). */
export const F_LINE_COLORS = 64
/** ACI-7 / foreground ink — canvas background remaps this batch. */
export const F_LINE_FOREGROUND = 128
/** v7: per-vertex draw-order keys. Line flags are u16 from v7 on. */
export const F_LINE_DRAW_ORDER_KEYS = 256
/** v9: entity identity and geometry ranges for editable display-list clients. */
export const F_LINE_ENTITY_SLOTS = 512

/** Optional mesh-batch feature flags (append-only; never renumber). */
export const F_MESH_INDICES = 1
export const F_MESH_HATCH = 2
export const F_MESH_GRADIENT_FILL = 4
export const F_MESH_GRADIENT_POS = 8
export const F_MESH_SIDE = 16
export const F_MESH_POINTS = 32
export const F_MESH_RENDER_ORDER = 64
/** v4: uvs + embedded raster texture (IMAGE / OLE). */
export const F_MESH_TEXTURE = 128
/** v5: per-vertex RGB (float 0–1). Requires u16 flags. */
export const F_MESH_COLORS = 256
/** ACI-7 / foreground ink — canvas background remaps this batch. */
export const F_MESH_FOREGROUND = 512
/** v6: mesh material opacity in [0, 1] (translucent SOLID / hatch fills). */
export const F_MESH_OPACITY = 1024
/** v7: per-vertex draw-order keys. */
export const F_MESH_DRAW_ORDER_KEYS = 2048
/** v8: per-vertex normals for shaded meshes. */
export const F_MESH_NORMALS = 4096
/** v8: shade lighting model + Realistic specular flag. */
export const F_MESH_SHADE_LIGHTING = 8192
/** v9: entity identity and geometry ranges for editable display-list clients. */
export const F_MESH_ENTITY_SLOTS = 16384

/** Hard cap on semantic slot records decoded from one display batch. */
export const ACEX_MAX_ENTITY_SLOTS_PER_BATCH = 1_000_000

/** Whether `keys` is worth storing (present and not all zero). */
function hasDrawOrderKeys(
  keys: Float32Array | undefined
): keys is Float32Array {
  if (!keys || keys.length === 0) return false
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] !== 0) return true
  }
  return false
}

/**
 * Rough uncompressed payload size for chunk-size budgeting.
 * Includes geometry buffers plus a small fixed overhead for headers/strings.
 */
export function acexHtmlEstimateLineBatchBytes(
  batch: AcExHtmlLineBatch
): number {
  let size = 256 + batch.positions.byteLength
  if (batch.indices) size += batch.indices.byteLength
  if (batch.colors) size += batch.colors.byteLength
  if (batch.lineDistances) size += batch.lineDistances.byteLength
  if (batch.linePattern) size += 64 + batch.linePattern.pattern.length * 8
  if (batch.drawOrderKeys) size += batch.drawOrderKeys.byteLength
  if (batch.entitySlots) {
    size += batch.entitySlots.reduce(
      (total, slot) => total + 24 + slot.objectId.length * 2,
      4
    )
  }
  return size
}

/**
 * Rough uncompressed payload size for chunk-size budgeting.
 */
export function acexHtmlEstimateMeshBatchBytes(
  batch: AcExHtmlMeshBatch
): number {
  let size = 256 + batch.positions.byteLength
  if (batch.indices) size += batch.indices.byteLength
  if (batch.colors) size += batch.colors.byteLength
  if (batch.gradientPositions) size += batch.gradientPositions.byteLength
  if (batch.uvs) size += batch.uvs.byteLength
  if (batch.texture) size += batch.texture.bytes.byteLength + 64
  if (batch.hatchPattern) size += 128
  if (batch.gradientFill) size += 64
  if (batch.drawOrderKeys) size += batch.drawOrderKeys.byteLength
  if (batch.normals) size += batch.normals.byteLength
  if (batch.shadeLighting) size += 2
  if (batch.entitySlots) {
    size += batch.entitySlots.reduce(
      (total, slot) => total + 24 + slot.objectId.length * 2,
      4
    )
  }
  if (
    typeof batch.opacity === 'number' &&
    Number.isFinite(batch.opacity) &&
    batch.opacity < 1
  ) {
    size += 4
  }
  return size
}

/** Writes one {@link AcExHtmlLineBatch} with length-prefixed buffers and feature flags. */
export function acexHtmlWriteLineBatch(
  writer: AcExHtmlBinaryWriter,
  batch: AcExHtmlLineBatch
): void {
  writer.writeString(batch.layer)
  writer.writeU32(batch.color >>> 0)
  writer.writeF64(batch.offset[0]!)
  writer.writeF64(batch.offset[1]!)
  writer.writeF64(batch.offset[2]!)
  writer.writeFloat32Array(batch.positions)

  let flags = 0
  if (batch.indices && batch.indices.length > 0) flags |= F_LINE_INDICES
  if (batch.linePattern) flags |= F_LINE_PATTERN
  if (batch.lineDistances && batch.lineDistances.length > 0) {
    flags |= F_LINE_DISTANCES
  }
  if (batch.lineWidth != null && batch.lineWidth > 0) {
    flags |= F_LINE_WIDTH
  }
  if (batch.renderOrder != null && batch.renderOrder !== 0) {
    flags |= F_LINE_RENDER_ORDER
  }
  if (batch.excludeFromOsnap) {
    flags |= F_LINE_EXCLUDE_OSNAP
  }
  if (batch.colors && batch.colors.length >= 3) {
    flags |= F_LINE_COLORS
  }
  if (batch.isForeground === true) {
    flags |= F_LINE_FOREGROUND
  }
  if (hasDrawOrderKeys(batch.drawOrderKeys)) {
    flags |= F_LINE_DRAW_ORDER_KEYS
  }
  if (batch.entitySlots && batch.entitySlots.length > 0) {
    flags |= F_LINE_ENTITY_SLOTS
  }
  writer.writeU16(flags)

  if (flags & F_LINE_INDICES) {
    writer.writeUint32Array(batch.indices!)
  }
  if (flags & F_LINE_PATTERN) {
    writer.writeJson(batch.linePattern!)
  }
  if (flags & F_LINE_DISTANCES) {
    writer.writeFloat32Array(batch.lineDistances!)
  }
  if (flags & F_LINE_WIDTH) {
    writer.writeF32(batch.lineWidth!)
  }
  if (flags & F_LINE_RENDER_ORDER) {
    writer.writeI32(batch.renderOrder!)
  }
  if (flags & F_LINE_COLORS) {
    writer.writeFloat32Array(batch.colors!)
  }
  if (flags & F_LINE_DRAW_ORDER_KEYS) {
    writer.writeFloat32Array(batch.drawOrderKeys!)
  }
  if (flags & F_LINE_ENTITY_SLOTS) {
    writeEntitySlots(
      writer,
      batch.entitySlots!,
      (batch.positions.length / 3) | 0,
      batch.indices?.length
    )
  }
}

/**
 * Reads one {@link AcExHtmlLineBatch}; unknown flag bits are ignored (reserved).
 *
 * @param reader - Reader positioned at the batch.
 * @param version - Schema version of the enclosing snapshot / chunk. Line
 *   flags are one byte before v7 and two bytes from v7 on.
 */
export function acexHtmlReadLineBatch(
  reader: AcExHtmlBinaryReader,
  version: number = ACEX_SNAPSHOT_VERSION
): AcExHtmlLineBatch {
  const layer = reader.readString()
  const color = reader.readU32()
  const offset: [number, number, number] = [
    reader.readF64(),
    reader.readF64(),
    reader.readF64()
  ]
  const positions = reader.readFloat32Array()
  const flags = version >= 7 ? reader.readU16() : reader.readU8()

  const batch: AcExHtmlLineBatch = { layer, color, offset, positions }
  if (flags & F_LINE_INDICES) {
    batch.indices = reader.readUint32Array()
  }
  if (flags & F_LINE_PATTERN) {
    batch.linePattern =
      reader.readJson<NonNullable<AcExHtmlLineBatch['linePattern']>>()
  }
  if (flags & F_LINE_DISTANCES) {
    batch.lineDistances = reader.readFloat32Array()
  }
  if (flags & F_LINE_WIDTH) {
    batch.lineWidth = reader.readF32()
  }
  if (flags & F_LINE_RENDER_ORDER) {
    batch.renderOrder = reader.readI32()
  }
  if (flags & F_LINE_EXCLUDE_OSNAP) {
    batch.excludeFromOsnap = true
  }
  if (flags & F_LINE_COLORS) {
    batch.colors = reader.readFloat32Array()
  }
  if (flags & F_LINE_FOREGROUND) {
    batch.isForeground = true
  }
  if (flags & F_LINE_DRAW_ORDER_KEYS) {
    batch.drawOrderKeys = reader.readFloat32Array()
  }
  if (version >= 9 && flags & F_LINE_ENTITY_SLOTS) {
    batch.entitySlots = readEntitySlots(
      reader,
      (positions.length / 3) | 0,
      batch.indices?.length
    )
  }
  return batch
}

/** Writes one {@link AcExHtmlMeshBatch} with length-prefixed buffers and feature flags. */
export function acexHtmlWriteMeshBatch(
  writer: AcExHtmlBinaryWriter,
  batch: AcExHtmlMeshBatch
): void {
  writer.writeString(batch.layer)
  writer.writeU32(batch.color >>> 0)
  writer.writeF64(batch.offset[0]!)
  writer.writeF64(batch.offset[1]!)
  writer.writeF64(batch.offset[2]!)
  writer.writeFloat32Array(batch.positions)

  let flags = 0
  if (batch.indices && batch.indices.length > 0) flags |= F_MESH_INDICES
  if (batch.hatchPattern) flags |= F_MESH_HATCH
  if (batch.gradientFill) flags |= F_MESH_GRADIENT_FILL
  if (batch.gradientPositions && batch.gradientPositions.length > 0) {
    flags |= F_MESH_GRADIENT_POS
  }
  if (batch.side != null) flags |= F_MESH_SIDE
  if (batch.points) flags |= F_MESH_POINTS
  if (batch.renderOrder != null && batch.renderOrder !== 0) {
    flags |= F_MESH_RENDER_ORDER
  }
  if (
    batch.texture &&
    batch.texture.bytes.length > 0 &&
    batch.uvs &&
    batch.uvs.length >= 2
  ) {
    flags |= F_MESH_TEXTURE
  }
  if (batch.colors && batch.colors.length >= 3) {
    flags |= F_MESH_COLORS
  }
  if (batch.isForeground === true) {
    flags |= F_MESH_FOREGROUND
  }
  if (
    typeof batch.opacity === 'number' &&
    Number.isFinite(batch.opacity) &&
    batch.opacity < 1
  ) {
    flags |= F_MESH_OPACITY
  }
  if (hasDrawOrderKeys(batch.drawOrderKeys)) {
    flags |= F_MESH_DRAW_ORDER_KEYS
  }
  if (batch.normals && batch.normals.length >= batch.positions.length) {
    flags |= F_MESH_NORMALS
  }
  if (batch.shadeLighting) {
    flags |= F_MESH_SHADE_LIGHTING
  }
  if (batch.entitySlots && batch.entitySlots.length > 0) {
    flags |= F_MESH_ENTITY_SLOTS
  }
  // v5: u16 so F_MESH_COLORS (256) fits; unknown high bits stay reserved.
  writer.writeU16(flags)

  if (flags & F_MESH_INDICES) {
    writer.writeUint32Array(batch.indices!)
  }
  if (flags & F_MESH_HATCH) {
    writer.writeJson(batch.hatchPattern!)
  }
  if (flags & F_MESH_GRADIENT_FILL) {
    writer.writeJson(batch.gradientFill!)
  }
  if (flags & F_MESH_GRADIENT_POS) {
    writer.writeFloat32Array(batch.gradientPositions!)
  }
  if (flags & F_MESH_SIDE) {
    writer.writeU8(batch.side!)
  }
  if (flags & F_MESH_RENDER_ORDER) {
    writer.writeI32(batch.renderOrder!)
  }
  if (flags & F_MESH_TEXTURE) {
    writer.writeFloat32Array(batch.uvs!)
    writer.writeString(batch.texture!.mimeType || 'image/png')
    writer.writeU32(batch.texture!.bytes.byteLength)
    writer.writeBytes(batch.texture!.bytes)
  }
  if (flags & F_MESH_COLORS) {
    writer.writeFloat32Array(batch.colors!)
  }
  if (flags & F_MESH_OPACITY) {
    writer.writeF32(Math.max(0, Math.min(1, batch.opacity!)))
  }
  if (flags & F_MESH_DRAW_ORDER_KEYS) {
    writer.writeFloat32Array(batch.drawOrderKeys!)
  }
  if (flags & F_MESH_NORMALS) {
    writer.writeFloat32Array(batch.normals!)
  }
  if (flags & F_MESH_SHADE_LIGHTING) {
    writer.writeU8(shadeLightingCode(batch.shadeLighting))
    writer.writeU8(batch.shadeSpecular === true ? 1 : 0)
  }
  if (flags & F_MESH_ENTITY_SLOTS) {
    writeEntitySlots(
      writer,
      batch.entitySlots!,
      (batch.positions.length / 3) | 0,
      batch.indices?.length
    )
  }
}

/** Reads one {@link AcExHtmlMeshBatch}; unknown flag bits are ignored (reserved). */
export function acexHtmlReadMeshBatch(
  reader: AcExHtmlBinaryReader,
  version: number = ACEX_SNAPSHOT_VERSION
): AcExHtmlMeshBatch {
  const layer = reader.readString()
  const color = reader.readU32()
  const offset: [number, number, number] = [
    reader.readF64(),
    reader.readF64(),
    reader.readF64()
  ]
  const positions = reader.readFloat32Array()
  const flags = reader.readU16()

  const batch: AcExHtmlMeshBatch = { layer, color, offset, positions }
  if (flags & F_MESH_INDICES) {
    batch.indices = reader.readUint32Array()
  }
  if (flags & F_MESH_HATCH) {
    batch.hatchPattern =
      reader.readJson<NonNullable<AcExHtmlMeshBatch['hatchPattern']>>()
  }
  if (flags & F_MESH_GRADIENT_FILL) {
    batch.gradientFill =
      reader.readJson<NonNullable<AcExHtmlMeshBatch['gradientFill']>>()
  }
  if (flags & F_MESH_GRADIENT_POS) {
    batch.gradientPositions = reader.readFloat32Array()
  }
  if (flags & F_MESH_SIDE) {
    batch.side = reader.readU8()
  }
  if (flags & F_MESH_POINTS) {
    batch.points = true
  }
  if (flags & F_MESH_RENDER_ORDER) {
    batch.renderOrder = reader.readI32()
  }
  if (flags & F_MESH_TEXTURE) {
    batch.uvs = reader.readFloat32Array()
    const mimeType = reader.readString() || 'image/png'
    const byteLength = reader.readU32()
    batch.texture = {
      mimeType,
      bytes: reader.readBytes(byteLength)
    }
  }
  if (flags & F_MESH_COLORS) {
    batch.colors = reader.readFloat32Array()
  }
  if (flags & F_MESH_FOREGROUND) {
    batch.isForeground = true
  }
  if (flags & F_MESH_OPACITY) {
    batch.opacity = Math.max(0, Math.min(1, reader.readF32()))
  }
  if (flags & F_MESH_DRAW_ORDER_KEYS) {
    batch.drawOrderKeys = reader.readFloat32Array()
  }
  if (flags & F_MESH_NORMALS) {
    batch.normals = reader.readFloat32Array()
  }
  if (flags & F_MESH_SHADE_LIGHTING) {
    batch.shadeLighting = shadeLightingFromCode(reader.readU8())
    batch.shadeSpecular = reader.readU8() !== 0
  }
  if (version >= 9 && flags & F_MESH_ENTITY_SLOTS) {
    batch.entitySlots = readEntitySlots(
      reader,
      (positions.length / 3) | 0,
      batch.indices?.length
    )
  }
  return batch
}

function writeEntitySlots(
  writer: AcExHtmlBinaryWriter,
  slots: readonly AcExHtmlEntitySlot[],
  vertexCount: number,
  indexCount: number | undefined
): void {
  if (slots.length > ACEX_MAX_ENTITY_SLOTS_PER_BATCH) {
    throw new RangeError('Entity slot count exceeds the ACEX batch limit.')
  }
  writer.writeU32(slots.length)
  for (const slot of slots) {
    if (
      !slot.objectId ||
      !Number.isSafeInteger(slot.vertexStart) ||
      slot.vertexStart < 0 ||
      !Number.isSafeInteger(slot.vertexCount) ||
      slot.vertexCount < 0 ||
      slot.vertexStart > vertexCount - slot.vertexCount ||
      (slot.indexStart == null) !== (slot.indexCount == null) ||
      (slot.indexStart != null &&
        (!Number.isSafeInteger(slot.indexStart) || slot.indexStart < 0)) ||
      (slot.indexCount != null &&
        (!Number.isSafeInteger(slot.indexCount) ||
          slot.indexCount < 0 ||
          (slot.indexCount === 0 && slot.indexStart !== 0) ||
          (slot.indexCount > 0 &&
            (indexCount == null ||
              slot.indexStart! > indexCount - slot.indexCount))))
    ) {
      throw new RangeError('Invalid ACEX entity slot.')
    }
    writer.writeString(slot.objectId)
    writer.writeU32(slot.vertexStart)
    writer.writeU32(slot.vertexCount)
    writer.writeU32(slot.indexStart ?? 0)
    writer.writeU32(slot.indexCount ?? 0)
  }
}

function readEntitySlots(
  reader: AcExHtmlBinaryReader,
  vertexCount: number,
  indexCount?: number
): AcExHtmlEntitySlot[] {
  const count = reader.readU32()
  if (count > ACEX_MAX_ENTITY_SLOTS_PER_BATCH) {
    throw new Error('Entity slot count exceeds the ACEX batch limit.')
  }
  const slots: AcExHtmlEntitySlot[] = []
  for (let index = 0; index < count; index++) {
    const objectId = reader.readString()
    const vertexStart = reader.readU32()
    const slotVertexCount = reader.readU32()
    const slotIndexStart = reader.readU32()
    const slotIndexCount = reader.readU32()
    if (
      !objectId ||
      vertexStart + slotVertexCount > vertexCount ||
      (slotIndexCount > 0 &&
        (indexCount == null || slotIndexStart + slotIndexCount > indexCount)) ||
      (slotIndexCount === 0 && slotIndexStart !== 0)
    ) {
      throw new Error('Invalid ACEX entity slot range.')
    }
    slots.push({
      objectId,
      vertexStart,
      vertexCount: slotVertexCount,
      ...(slotIndexCount > 0
        ? { indexStart: slotIndexStart, indexCount: slotIndexCount }
        : {})
    })
  }
  return slots
}

function shadeLightingCode(
  lighting: AcExHtmlMeshBatch['shadeLighting']
): number {
  if (lighting === 'gooch') return 2
  if (lighting === 'gray') return 3
  return 1
}

function shadeLightingFromCode(
  code: number
): NonNullable<AcExHtmlMeshBatch['shadeLighting']> {
  if (code === 2) return 'gooch'
  if (code === 3) return 'gray'
  return 'phong'
}
