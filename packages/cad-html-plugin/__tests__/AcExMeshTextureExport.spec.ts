/** @jest-environment jsdom */

import './helpers/installTextCodecs'

// Value import after the polyfill: `@mlightcad/data-model` needs TextDecoder in jsdom.
import { TextDecoder, TextEncoder } from 'util'
Object.assign(globalThis, { TextDecoder, TextEncoder })

import {
  acexHtmlReadMeshBatch,
  acexHtmlWriteMeshBatch
} from '@mlightcad/cad-html-core'
import {
  AcExHtmlBinaryReader,
  AcExHtmlBinaryWriter
} from '@mlightcad/cad-html-core'
import {
  acexHtmlCreateViewerMeshMaterial,
  acexHtmlExportUvsForPositionSlice,
  acexHtmlIsTransparentImagePlaceholder,
  acexHtmlReleaseExportedTextureBytes
} from '@mlightcad/cad-html-core'
import {
  acexHtmlDecodeSnapshot,
  acexHtmlEncodeSnapshot
} from '@mlightcad/cad-html-core'
import { ACEX_SNAPSHOT_VERSION } from '@mlightcad/cad-html-core'
import * as THREE from 'three'

describe('AcEx mesh texture export', () => {
  it('round-trips uvs + png texture through the binary mesh codec', () => {
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3])
    const writer = new AcExHtmlBinaryWriter()
    acexHtmlWriteMeshBatch(writer, {
      layer: '0',
      color: 0xffffff,
      offset: [1, 2, 0],
      positions: Float32Array.from([0, 0, 0, 10, 0, 0, 10, 5, 0, 0, 5, 0]),
      indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
      uvs: Float32Array.from([0, 0, 1, 0, 1, 1, 0, 1]),
      texture: { mimeType: 'image/png', bytes: png },
      side: THREE.DoubleSide
    })

    const decoded = acexHtmlReadMeshBatch(
      new AcExHtmlBinaryReader(writer.toUint8Array())
    )
    expect(decoded.uvs).toEqual(Float32Array.from([0, 0, 1, 0, 1, 1, 0, 1]))
    expect(decoded.texture?.mimeType).toBe('image/png')
    expect(Array.from(decoded.texture?.bytes ?? [])).toEqual(Array.from(png))
  })

  it('round-trips a textured mesh through acexHtmlEncodeSnapshot', () => {
    const snapshot = {
      version: ACEX_SNAPSHOT_VERSION,
      meta: {
        createdAt: '2026-01-01T00:00:00.000Z',
        extents: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        units: {
          insunits: 4,
          lunits: 2,
          luprec: 4,
          aunits: 0,
          auprec: 0,
          measurement: 1,
          ltscale: 1,
          angbase: 0,
          angdir: 0
        },
        background: 0
      },
      layers: [{ name: '0', color: 0xffffff, visible: true }],
      layouts: [
        {
          btrId: 'ms',
          name: '*Model_Space',
          isModelSpace: true,
          lineBatches: [],
          meshBatches: [
            {
              layer: '0',
              color: 0xffffff,
              offset: [0, 0, 0] as [number, number, number],
              positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0]),
              indices: Uint32Array.from([0, 1, 2]),
              uvs: Float32Array.from([0, 0, 1, 0, 1, 1]),
              texture: {
                mimeType: 'image/png',
                bytes: Uint8Array.from([1, 2, 3, 4])
              }
            }
          ]
        }
      ],
      activeLayoutBtrId: 'ms'
    }

    const decoded = acexHtmlDecodeSnapshot(
      acexHtmlEncodeSnapshot(snapshot).payload
    )
    const mesh = decoded.layouts[0]!.meshBatches[0]!
    expect(mesh.uvs?.length).toBe(6)
    expect(Array.from(mesh.texture!.bytes)).toEqual([1, 2, 3, 4])
  })

  it('exports uvs trimmed to the position vertex count', () => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(12), 3)
    )
    geometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(
        new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 9, 9]),
        2
      )
    )
    const uvs = acexHtmlExportUvsForPositionSlice(
      geometry,
      new Float32Array(12) // 4 vertices
    )
    expect(uvs).toEqual(Float32Array.from([0, 0, 1, 0, 1, 1, 0, 1]))
  })

  it('detects transparent IMAGE/OLE placeholders without a map', () => {
    expect(
      acexHtmlIsTransparentImagePlaceholder(
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 })
      )
    ).toBe(true)
    expect(
      acexHtmlIsTransparentImagePlaceholder(
        new THREE.MeshBasicMaterial({
          map: new THREE.Texture(),
          transparent: true,
          opacity: 1
        })
      )
    ).toBe(false)
  })

  it('round-trips shaded mesh lighting and normals through the binary codec', () => {
    const writer = new AcExHtmlBinaryWriter()
    acexHtmlWriteMeshBatch(writer, {
      layer: '0',
      color: 0x00ff00,
      offset: [0, 0, 0],
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: Uint32Array.from([0, 1, 2]),
      normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      shadeLighting: 'gooch',
      shadeSpecular: true
    })
    const decoded = acexHtmlReadMeshBatch(
      new AcExHtmlBinaryReader(writer.toUint8Array())
    )
    expect(decoded.shadeLighting).toBe('gooch')
    expect(decoded.shadeSpecular).toBe(true)
    expect(Array.from(decoded.normals!)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1])
  })

  it('rebuilds a Phong material for shaded snapshot meshes', () => {
    const material = acexHtmlCreateViewerMeshMaterial({
      layer: '0',
      color: 0xff0000,
      offset: [0, 0, 0],
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: Uint32Array.from([0, 1, 2]),
      shadeLighting: 'phong',
      shadeSpecular: true
    })
    expect(material).toBeInstanceOf(THREE.MeshPhongMaterial)
    expect(material.userData.meshLighting).toBe('phong')
    expect(material.userData.meshSpecular).toBe(true)
  })

  it('round-trips mesh opacity through the binary mesh codec', () => {
    const writer = new AcExHtmlBinaryWriter()
    acexHtmlWriteMeshBatch(writer, {
      layer: '0',
      color: 0xff0000,
      offset: [0, 0, 0],
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0]),
      indices: Uint32Array.from([0, 1, 2]),
      opacity: 191 / 255
    })
    const decoded = acexHtmlReadMeshBatch(
      new AcExHtmlBinaryReader(writer.toUint8Array())
    )
    expect(decoded.opacity).toBeCloseTo(191 / 255, 5)
  })

  it('applies exported opacity on solid viewer materials', () => {
    const material = acexHtmlCreateViewerMeshMaterial({
      layer: '0',
      color: 0xff0000,
      offset: [0, 0, 0],
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0]),
      indices: Uint32Array.from([0, 1, 2]),
      opacity: 63 / 255
    })
    expect(material.transparent).toBe(true)
    expect(material.opacity).toBeCloseTo(63 / 255, 5)
    expect(material.depthWrite).toBe(true)
  })

  it('acexHtmlReleaseExportedTextureBytes clears PNG payloads after GPU upload', () => {
    const texture = {
      mimeType: 'image/png',
      bytes: Uint8Array.from([1, 2, 3, 4])
    }
    acexHtmlReleaseExportedTextureBytes(texture)
    expect(texture.bytes).toHaveLength(0)
  })
})
