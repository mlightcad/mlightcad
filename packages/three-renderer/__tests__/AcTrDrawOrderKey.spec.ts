import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { AcTrBatchedLine } from '../src/batch/AcTrBatchedLine'
import { AcTrBatchedLine2 } from '../src/batch/AcTrBatchedLine2'
import { AcTrBatchedMesh } from '../src/batch/AcTrBatchedMesh'
import {
  ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
  actrInjectDrawOrderKeyVertex,
  actrIsDrawOrderKeyMaterial,
  actrPatchMaterialForDrawOrderKey
} from '../src/batch/AcTrDrawOrderKey'
import {
  actrClearEntityDrawOrderZRegistry,
  actrNoteDrawOrderKey
} from '../src/batch/AcTrDrawOrderZ'
import { AcTrSharedGeometryBatch } from '../src/batch/AcTrSharedGeometryBatch'
import { AcTrCamera } from '../src/viewport/AcTrCamera'

function segment(x: number) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([x, 0, 0, x + 1, 0, 0], 3)
  )
  return geometry
}

function triangle(x: number) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([x, 0, 0, x + 1, 0, 0, x, 1, 0], 3)
  )
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1))
  return geometry
}

function keyAttribute(geometry: THREE.BufferGeometry) {
  return geometry.getAttribute(
    ACTR_DRAW_ORDER_KEY_ATTRIBUTE
  ) as THREE.BufferAttribute
}

function slotKeys(
  geometry: THREE.BufferGeometry,
  info: { vertexStart: number; vertexCount: number }
) {
  const keys = keyAttribute(geometry)
  const out: number[] = []
  for (let i = 0; i < info.vertexCount; i++) {
    out.push(keys.getX(info.vertexStart + i))
  }
  return out
}

describe('actrInjectDrawOrderKeyVertex', () => {
  it('shifts depth after gl_Position is final and declares the attribute', () => {
    const source = [
      '#include <common>',
      'void main() {',
      '#include <project_vertex>',
      '#include <logdepthbuf_vertex>',
      '#include <clipping_planes_vertex>',
      '}'
    ].join('\n')
    const patched = actrInjectDrawOrderKeyVertex(source)
    expect(patched).toContain('attribute float drawOrderKey;')
    const apply = patched.indexOf('gl_Position.z +=')
    expect(apply).toBeGreaterThan(patched.indexOf('#include <project_vertex>'))
    expect(apply).toBeLessThan(patched.indexOf('#include <logdepthbuf_vertex>'))
    // Idempotent.
    expect(actrInjectDrawOrderKeyVertex(patched)).toBe(patched)
  })

  it('falls back to the end of main for shaders without chunk anchors', () => {
    const source = 'void main() {\n  gl_Position = vec4(0.0);\n}\n'
    const patched = actrInjectDrawOrderKeyVertex(source)
    expect(patched.startsWith('attribute float drawOrderKey;')).toBe(true)
    expect(patched.indexOf('gl_Position.z +=')).toBeGreaterThan(
      patched.indexOf('gl_Position = vec4(0.0);')
    )
  })
})

describe('actrPatchMaterialForDrawOrderKey', () => {
  it('patches built-in materials through onBeforeCompile with a default of 0', () => {
    const material = new THREE.LineBasicMaterial()
    const baseKey = material.customProgramCacheKey()
    actrPatchMaterialForDrawOrderKey(material)
    expect(actrIsDrawOrderKeyMaterial(material)).toBe(true)
    expect(
      (material as unknown as { defaultAttributeValues: object })
        .defaultAttributeValues
    ).toEqual({ drawOrderKey: [0] })
    expect(material.customProgramCacheKey()).not.toBe(baseKey)

    const shader = {
      vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader,
      uniforms: {}
    } as unknown as THREE.WebGLProgramParametersWithUniforms
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer)
    expect(shader.vertexShader).toContain('attribute float drawOrderKey;')
    expect(shader.vertexShader).toContain('gl_Position.z +=')
  })

  it('edits ShaderMaterial sources (LineMaterial) in place', () => {
    const material = new THREE.ShaderMaterial({
      vertexShader:
        '#include <common>\nvoid main() {\n#include <project_vertex>\n#include <clipping_planes_vertex>\n}',
      fragmentShader: 'void main() {}'
    })
    actrPatchMaterialForDrawOrderKey(material)
    expect(material.vertexShader).toContain('attribute float drawOrderKey;')
    expect(
      (material.defaultAttributeValues as Record<string, number[]>).drawOrderKey
    ).toEqual([0])
    const fatLine = new LineMaterial()
    expect(() => actrPatchMaterialForDrawOrderKey(fatLine)).not.toThrow()
  })
})

describe('batch draw-order keys', () => {
  it('keeps per-slot keys through growth, compaction and rewrites', () => {
    const batch = new AcTrBatchedLine(2, 2, new THREE.LineBasicMaterial())
    const ids = [0, 1, 2, 3].map(i => batch.addGeometry(segment(i * 10)))
    ids.forEach((id, i) => batch.setDrawOrderKeyAt(id, 100 + i))
    const geometry = () => batch.geometry
    ids.forEach((id, i) =>
      expect(slotKeys(geometry(), batch.getGeometryRangeAt(id))).toEqual([
        100 + i,
        100 + i
      ])
    )

    batch.deleteGeometry(ids[1])
    batch.optimize()
    for (const id of [ids[0], ids[2], ids[3]]) {
      const key = batch.getDrawOrderKeyAt(id)
      expect(slotKeys(geometry(), batch.getGeometryRangeAt(id))).toEqual([
        key,
        key
      ])
    }

    batch.setGeometryAt(ids[2], segment(99))
    expect(slotKeys(geometry(), batch.getGeometryRangeAt(ids[2]))).toEqual([
      102, 102
    ])
    // Positions stay at their real Z.
    const position = geometry().getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      expect(position.getZ(i)).toBe(0)
    }
  })

  it('accepts appended geometry that has no drawOrderKey attribute', () => {
    const batch = new AcTrBatchedMesh(3, 3, new THREE.MeshBasicMaterial())
    const first = batch.addGeometry(triangle(0))
    batch.setDrawOrderKeyAt(first, 7)
    const second = batch.addGeometry(triangle(5))
    expect(batch.getDrawOrderKeyAt(second)).toBe(0)
    expect(slotKeys(batch.geometry, batch.getGeometryRangeAt(first))).toEqual([
      7, 7, 7
    ])
  })

  it('stores one instanced key per wide-line segment', () => {
    const batch = new AcTrBatchedLine2(1, new LineMaterial())
    const geometry = (x: number) => {
      const g = new LineSegmentsGeometry()
      g.setPositions([x, 0, 0, x + 1, 0, 0, x + 1, 0, 0, x + 2, 0, 0])
      return g
    }
    const a = batch.addGeometry(geometry(0))
    batch.setDrawOrderKeyAt(a, 3)
    const b = batch.addGeometry(geometry(10))
    batch.setDrawOrderKeyAt(b, 4)
    const keys = keyAttribute(batch.geometry) as THREE.InstancedBufferAttribute
    expect(keys.isInstancedBufferAttribute).toBe(true)
    expect(slotKeys(batch.geometry, batch.getGeometryRangeAt(a))).toEqual([
      3, 3
    ])
    expect(slotKeys(batch.geometry, batch.getGeometryRangeAt(b))).toEqual([
      4, 4
    ])
  })

  it('gives shared-template instances their own instanced keys', () => {
    const template = segment(0)
    const batch = new AcTrSharedGeometryBatch(
      template,
      new THREE.LineBasicMaterial(),
      new THREE.Vector3(),
      'line',
      template.uuid
    )
    for (let i = 0; i < 40; i++) {
      batch.addInstance(
        new THREE.Matrix4().makeTranslation(i, 0, 0),
        `insert-${i}`,
        false,
        i + 0.5
      )
    }
    const keys = keyAttribute(template) as THREE.InstancedBufferAttribute
    expect(keys.isInstancedBufferAttribute).toBe(true)
    expect(keys.getX(0)).toBe(0.5)
    expect(keys.getX(39)).toBe(39.5)
    expect(batch.getDrawOrderKeyAt(39)).toBe(39.5)
    // Standalone views of one slot must not carry the instanced buffer.
    const single = batch.getObjectAt(3) as THREE.LineSegments
    expect(single.geometry.hasAttribute(ACTR_DRAW_ORDER_KEY_ATTRIBUTE)).toBe(
      false
    )
    single.geometry.dispose()
  })
})

describe('camera depth fitting with draw-order keys', () => {
  afterEach(() => actrClearEntityDrawOrderZRegistry())

  it('extends the plan-view band by the key extent', () => {
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
    const camera = new AcTrCamera(ortho)
    camera.fitDepthRange(0, 0)
    expect(ortho.position.z).toBe(AcTrCamera.DEFAULT_DEPTH_HALF)

    actrNoteDrawOrderKey(-50)
    actrNoteDrawOrderKey(4000)
    camera.fitDepthRange(0, 10)
    // Highest key sits 4000 above the top geometry (plus the margin).
    expect(ortho.position.z).toBeGreaterThanOrEqual(4010)
    expect(ortho.position.z - ortho.far).toBeLessThanOrEqual(-500)
  })
})
