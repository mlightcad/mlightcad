import {
  ACEC_CHUNK_MAGIC,
  ACEX_SNAPSHOT_VERSION,
  acexHtmlApplyBatchDrawOrderKeys,
  AcExHtmlBinaryReader,
  AcExHtmlBinaryWriter,
  acexHtmlCreateEmptyDepthRange,
  acexHtmlDecodeChunkBinary,
  acexHtmlDecodeSnapshotBinary,
  acexHtmlEncodeChunkBinary,
  acexHtmlEncodeSnapshotBinary,
  acexHtmlExpandDepthRangeFromBatch,
  acexHtmlExpandDrawOrderKeyExtentFromBatches,
  acexHtmlIsReadableSnapshotVersion,
  type AcExHtmlLineBatch,
  type AcExHtmlMeshBatch,
  acexHtmlOmitNonFinitePrimitives,
  acexHtmlReadLineBatch,
  acexHtmlRebasePlainDrawableSliceAroundCentroid,
  type AcExHtmlSnapshot,
  acexHtmlSplitLineBatch,
  acexHtmlSplitMeshBatch
} from '@mlightcad/cad-html-core'
import * as THREE from 'three'

import { ACTR_DRAW_ORDER_KEY_ATTRIBUTE } from '../../three-renderer/src/batch/AcTrDrawOrderKey'

/** The patch gives every material a `drawOrderKey` default of 0. */
function isDrawOrderKeyPatched(material: THREE.Material): boolean {
  const defaults = (
    material as THREE.Material & {
      defaultAttributeValues?: Record<string, number[]>
    }
  ).defaultAttributeValues
  return defaults?.[ACTR_DRAW_ORDER_KEY_ATTRIBUTE]?.[0] === 0
}

function snapshotWith(
  lineBatches: AcExHtmlLineBatch[],
  meshBatches: AcExHtmlMeshBatch[]
): AcExHtmlSnapshot {
  return {
    version: ACEX_SNAPSHOT_VERSION,
    meta: {
      title: 'keys',
      createdAt: '2026-12-22T00:00:00.000Z',
      background: 0,
      extents: { minX: 0, minY: 0, maxX: 10, maxY: 10 }
    } as unknown as AcExHtmlSnapshot['meta'],
    layers: [{ name: '0', color: 0xffffff, visible: true }],
    activeLayoutBtrId: 'ms',
    layouts: [
      {
        btrId: 'ms',
        name: 'Model',
        isModelSpace: true,
        lineBatches,
        meshBatches
      }
    ]
  }
}

describe('ACEX v9 entity slots and shaded mesh lighting', () => {
  it('bumps the snapshot version and still reads v6 through v8', () => {
    expect(ACEX_SNAPSHOT_VERSION).toBe(9)
    expect(acexHtmlIsReadableSnapshotVersion(6)).toBe(true)
    expect(acexHtmlIsReadableSnapshotVersion(7)).toBe(true)
    expect(acexHtmlIsReadableSnapshotVersion(8)).toBe(true)
    expect(acexHtmlIsReadableSnapshotVersion(9)).toBe(true)
    expect(acexHtmlIsReadableSnapshotVersion(5)).toBe(false)
    expect(acexHtmlIsReadableSnapshotVersion(10)).toBe(false)
  })

  it('round-trips line/mesh keys and entity slots through the snapshot codec', () => {
    const snapshot = snapshotWith(
      [
        {
          layer: '0',
          color: 0xffffff,
          offset: [0, 0, 0],
          positions: new Float32Array([0, 0, 0, 10, 0, 0]),
          drawOrderKeys: new Float32Array([4, 4]),
          entitySlots: [
            {
              objectId: 'line-1',
              vertexStart: 0,
              vertexCount: 2
            }
          ]
        }
      ],
      [
        {
          layer: '0',
          color: 0xff0000,
          offset: [0, 0, 0],
          positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          indices: new Uint32Array([0, 1, 2]),
          drawOrderKeys: new Float32Array([-49, -49, -49]),
          entitySlots: [
            {
              objectId: 'face-1',
              vertexStart: 0,
              vertexCount: 3,
              indexStart: 0,
              indexCount: 3
            }
          ]
        }
      ]
    )
    const decoded = acexHtmlDecodeSnapshotBinary(
      acexHtmlEncodeSnapshotBinary(snapshot)
    )
    const layout = decoded.layouts[0]!
    expect(Array.from(layout.lineBatches[0]!.drawOrderKeys!)).toEqual([4, 4])
    expect(Array.from(layout.meshBatches[0]!.drawOrderKeys!)).toEqual([
      -49, -49, -49
    ])
    expect(layout.lineBatches[0]!.entitySlots).toEqual([
      { objectId: 'line-1', vertexStart: 0, vertexCount: 2 }
    ])
    expect(layout.meshBatches[0]!.entitySlots).toEqual([
      {
        objectId: 'face-1',
        vertexStart: 0,
        vertexCount: 3,
        indexStart: 0,
        indexCount: 3
      }
    ])
    expect(Array.from(layout.lineBatches[0]!.positions)).toEqual([
      0, 0, 0, 10, 0, 0
    ])
  })

  it('keeps entity ranges when indexed batches are split into package chunks', () => {
    const sequentialLineBatch: AcExHtmlLineBatch = {
      layer: '0',
      color: 0xffffff,
      offset: [0, 0, 0],
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]),
      entitySlots: [
        { objectId: 'line-a', vertexStart: 0, vertexCount: 2 },
        { objectId: 'line-b', vertexStart: 2, vertexCount: 2 }
      ]
    }
    const sequentialPieces = acexHtmlSplitLineBatch(sequentialLineBatch, 300)
    expect(sequentialPieces).toHaveLength(2)
    expect(sequentialPieces.map(piece => piece.entitySlots)).toEqual([
      [{ objectId: 'line-a', vertexStart: 0, vertexCount: 2 }],
      [{ objectId: 'line-b', vertexStart: 0, vertexCount: 2 }]
    ])

    const lineBatch: AcExHtmlLineBatch = {
      layer: '0',
      color: 0xffffff,
      offset: [0, 0, 0],
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]),
      indices: new Uint32Array([0, 1, 2, 3]),
      entitySlots: [
        {
          objectId: 'line-a',
          vertexStart: 0,
          vertexCount: 2,
          indexStart: 0,
          indexCount: 2
        },
        {
          objectId: 'line-b',
          vertexStart: 2,
          vertexCount: 2,
          indexStart: 2,
          indexCount: 2
        }
      ]
    }
    const linePieces = acexHtmlSplitLineBatch(lineBatch, 100)
    expect(linePieces).toHaveLength(2)
    expect(linePieces.map(piece => piece.entitySlots)).toEqual([
      [
        {
          objectId: 'line-a',
          vertexStart: 0,
          vertexCount: 2,
          indexStart: 0,
          indexCount: 2
        }
      ],
      [
        {
          objectId: 'line-b',
          vertexStart: 0,
          vertexCount: 2,
          indexStart: 0,
          indexCount: 2
        }
      ]
    ])

    const meshBatch: AcExHtmlMeshBatch = {
      layer: '0',
      color: 0xffffff,
      offset: [0, 0, 0],
      positions: new Float32Array([
        0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0
      ]),
      indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
      entitySlots: [
        {
          objectId: 'face-a',
          vertexStart: 0,
          vertexCount: 3,
          indexStart: 0,
          indexCount: 3
        },
        {
          objectId: 'face-b',
          vertexStart: 3,
          vertexCount: 3,
          indexStart: 3,
          indexCount: 3
        }
      ]
    }
    const meshPieces = acexHtmlSplitMeshBatch(meshBatch, 100)
    expect(meshPieces).toHaveLength(2)
    expect(meshPieces.map(piece => piece.entitySlots)).toEqual([
      [
        {
          objectId: 'face-a',
          vertexStart: 0,
          vertexCount: 3,
          indexStart: 0,
          indexCount: 3
        }
      ],
      [
        {
          objectId: 'face-b',
          vertexStart: 0,
          vertexCount: 3,
          indexStart: 0,
          indexCount: 3
        }
      ]
    ])
  })

  it('does not store keys that are all zero', () => {
    const chunk = {
      version: ACEX_SNAPSHOT_VERSION,
      layoutBtrId: 'ms',
      lineBatches: [
        {
          layer: '0',
          color: 0xffffff,
          offset: [0, 0, 0] as [number, number, number],
          positions: new Float32Array([0, 0, 0, 10, 0, 0]),
          drawOrderKeys: new Float32Array([0, 0]),
          entitySlots: [
            {
              objectId: 'line-1',
              vertexStart: 0,
              vertexCount: 2
            }
          ]
        }
      ],
      meshBatches: []
    }
    const decoded = acexHtmlDecodeChunkBinary(acexHtmlEncodeChunkBinary(chunk))
    expect(decoded.lineBatches[0]!.drawOrderKeys).toBeUndefined()
    expect(decoded.lineBatches[0]!.entitySlots).toEqual([
      { objectId: 'line-1', vertexStart: 0, vertexCount: 2 }
    ])
  })

  it('decodes a v6 chunk whose line flags are one byte', () => {
    const writer = new AcExHtmlBinaryWriter()
    writer.writeU32(ACEC_CHUNK_MAGIC)
    writer.writeU8(6)
    writer.writeU8(0)
    writer.writeU8(0)
    writer.writeU8(0)
    writer.writeString('ms')
    writer.writeU32(1)
    writer.writeString('0')
    writer.writeU32(0xffffff)
    writer.writeF64(1)
    writer.writeF64(2)
    writer.writeF64(3)
    writer.writeFloat32Array(new Float32Array([0, 0, 0, 10, 0, 0]))
    writer.writeU8(16) // F_LINE_RENDER_ORDER
    writer.writeI32(-1)
    writer.writeU32(0)

    const decoded = acexHtmlDecodeChunkBinary(writer.toUint8Array())
    expect(decoded.lineBatches).toHaveLength(1)
    expect(decoded.lineBatches[0]!.renderOrder).toBe(-1)
    expect(decoded.lineBatches[0]!.offset).toEqual([1, 2, 3])
    expect(decoded.lineBatches[0]!.drawOrderKeys).toBeUndefined()
  })

  it('reads line flags as u16 from v7 on', () => {
    const writer = new AcExHtmlBinaryWriter()
    writer.writeString('0')
    writer.writeU32(0)
    writer.writeF64(0)
    writer.writeF64(0)
    writer.writeF64(0)
    writer.writeFloat32Array(new Float32Array([0, 0, 0, 1, 0, 0]))
    writer.writeU16(256) // F_LINE_DRAW_ORDER_KEYS
    writer.writeFloat32Array(new Float32Array([2, 2]))
    const batch = acexHtmlReadLineBatch(
      new AcExHtmlBinaryReader(writer.toUint8Array()),
      7
    )
    expect(Array.from(batch.drawOrderKeys!)).toEqual([2, 2])
  })

  it('keeps keys aligned when splitting sequential line batches', () => {
    const segmentCount = 2000
    const positions = new Float32Array(segmentCount * 6)
    const keys = new Float32Array(segmentCount * 2)
    for (let i = 0; i < segmentCount; i++) {
      positions[i * 6] = i
      positions[i * 6 + 3] = i + 1
      keys[i * 2] = i
      keys[i * 2 + 1] = i
    }
    const pieces = acexHtmlSplitLineBatch(
      {
        layer: '0',
        color: 0,
        offset: [0, 0, 0],
        positions,
        drawOrderKeys: keys
      },
      4096
    )
    expect(pieces.length).toBeGreaterThan(1)
    for (const piece of pieces) {
      const count = piece.positions.length / 6
      expect(piece.drawOrderKeys!.length).toBe(count * 2)
      for (let s = 0; s < count; s++) {
        expect(piece.drawOrderKeys![s * 2]).toBe(piece.positions[s * 6])
      }
    }
  })

  it('remaps keys with vertices when splitting indexed meshes', () => {
    const triangleCount = 1500
    const positions = new Float32Array(triangleCount * 9)
    const indices = new Uint32Array(triangleCount * 3)
    const keys = new Float32Array(triangleCount * 3)
    for (let t = 0; t < triangleCount; t++) {
      for (let v = 0; v < 3; v++) {
        const vertex = t * 3 + v
        positions[vertex * 3] = t
        positions[vertex * 3 + 1] = v
        indices[vertex] = vertex
        keys[vertex] = t
      }
    }
    const pieces = acexHtmlSplitMeshBatch(
      {
        layer: '0',
        color: 0,
        offset: [0, 0, 0],
        positions,
        indices,
        drawOrderKeys: keys
      },
      8192
    )
    expect(pieces.length).toBeGreaterThan(1)
    for (const piece of pieces) {
      const vertexCount = piece.positions.length / 3
      expect(piece.drawOrderKeys!.length).toBe(vertexCount)
      for (let v = 0; v < vertexCount; v++) {
        expect(piece.drawOrderKeys![v]).toBe(piece.positions[v * 3])
      }
    }
  })

  it('drops keys together with non-finite primitives and keeps them on rebase', () => {
    const slice = acexHtmlOmitNonFinitePrimitives(
      {
        positions: new Float64Array([0, 0, 0, 1, 0, 0, NaN, 0, 0, 2, 0, 0]),
        drawOrderKeys: new Float32Array([1, 1, 2, 2])
      },
      2
    )
    expect(Array.from(slice.drawOrderKeys!)).toEqual([1, 1])
    const rebased = acexHtmlRebasePlainDrawableSliceAroundCentroid(slice)
    expect(Array.from(rebased.slice.drawOrderKeys!)).toEqual([1, 1])
  })

  it('fits the viewer depth band around z + key', () => {
    const range = acexHtmlCreateEmptyDepthRange()
    acexHtmlExpandDepthRangeFromBatch(range, {
      layer: '0',
      color: 0,
      offset: [0, 0, 10],
      positions: new Float32Array([0, 0, 0, 1, 0, 0]),
      drawOrderKeys: new Float32Array([-50, 3])
    })
    expect(range.min).toBe(-40)
    expect(range.max).toBe(13)
  })

  it('tracks the loaded key range for the orbit camera', () => {
    const extent = { min: 0, max: 0 }
    acexHtmlExpandDrawOrderKeyExtentFromBatches(
      extent,
      [
        {
          layer: '0',
          color: 0,
          offset: [0, 0, 0],
          positions: new Float32Array([0, 0, 0, 1, 0, 0]),
          drawOrderKeys: new Float32Array([2, 7])
        }
      ],
      [
        {
          layer: '0',
          color: 0,
          offset: [0, 0, 0],
          positions: new Float32Array(9),
          drawOrderKeys: new Float32Array([-49, -49, -48])
        }
      ]
    )
    expect(extent).toEqual({ min: -49, max: 7 })
  })

  it('attaches per-vertex keys and patches the viewer material', () => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3)
    )
    const material = new THREE.LineBasicMaterial()
    const object = new THREE.LineSegments(geometry, material)
    expect(
      acexHtmlApplyBatchDrawOrderKeys(object, new Float32Array([5, 5]))
    ).toBe(true)
    const attr = geometry.getAttribute(ACTR_DRAW_ORDER_KEY_ATTRIBUTE)
    expect(attr.count).toBe(2)
    expect(attr.getX(1)).toBe(5)
    expect(isDrawOrderKeyPatched(material)).toBe(true)
  })

  it('leaves unkeyed batches and mismatched key buffers alone', () => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3)
    )
    const material = new THREE.LineBasicMaterial()
    const object = new THREE.LineSegments(geometry, material)
    expect(acexHtmlApplyBatchDrawOrderKeys(object, undefined)).toBe(false)
    expect(acexHtmlApplyBatchDrawOrderKeys(object, new Float32Array([1]))).toBe(
      false
    )
    expect(geometry.getAttribute(ACTR_DRAW_ORDER_KEY_ATTRIBUTE)).toBeUndefined()
    expect(isDrawOrderKeyPatched(material)).toBe(false)
  })

  it('uses one key per segment instance for wide lines', () => {
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute(
      'instanceStart',
      new THREE.InstancedBufferAttribute(new Float32Array(6), 3)
    )
    const object = new THREE.Mesh(geometry, new THREE.ShaderMaterial())
    expect(
      acexHtmlApplyBatchDrawOrderKeys(object, new Float32Array([1, 1, 9, 9]))
    ).toBe(true)
    const attr = geometry.getAttribute(
      ACTR_DRAW_ORDER_KEY_ATTRIBUTE
    ) as THREE.InstancedBufferAttribute
    expect(attr.isInstancedBufferAttribute).toBe(true)
    expect(Array.from(attr.array)).toEqual([1, 9])
  })
})
