import type { MTextObject } from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

import { AcTrMeshGlyphWorldBatch } from '../src/batch/AcTrMeshGlyphWorldBatch'

const mockBatch = new AcTrMeshGlyphWorldBatch()
const mockGeometry = new THREE.BoxGeometry(1, 1, 1)
const mockMaterial = new THREE.MeshBasicMaterial()

// Routes the glyph entity through a real world batch so removal and enqueue
// interact exactly as in the scene.
jest.mock('../src/renderer/AcTrMTextRenderer', () => ({
  AcTrMTextRenderer: {
    getInstance: jest.fn(() => ({
      getMeshGlyphInstancing: () => true,
      removeMeshGlyphInstances: (objectId: string) =>
        mockBatch.removeByObjectId(objectId),
      removeMeshGlyphSourceInstances: (objectId: string, sourceId: string) =>
        mockBatch.removeBySourceId(objectId, sourceId),
      enqueueMeshGlyphPlacementsFromObject: (
        object: THREE.Object3D,
        meta: { objectId: string; layerName: string; sourceId?: string }
      ) => {
        object.updateMatrixWorld(true)
        mockBatch.enqueue(
          [new Float64Array(object.matrixWorld.elements)],
          mockGeometry,
          mockMaterial,
          meta
        )
        return 1
      }
    }))
  }
}))

import type { AcTrBatchDrawPolicy } from '../src/draw/AcTrBatchDrawPolicy'
import { AcTrGlyphEntity } from '../src/object/AcTrGlyphEntity'
import type { AcTrMTextRenderer } from '../src/renderer/AcTrMTextRenderer'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'

const unbatchPolicy: AcTrBatchDrawPolicy = {
  resolveDrawMode: () => 'unbatch'
}

class AcTrTestGlyphEntity extends AcTrGlyphEntity {
  constructor(batchObjectId: string) {
    super(
      new AcTrRenderContext(new AcTrStyleManager(), unbatchPolicy),
      { color: 7, layer: '0' } as never,
      { font: 'simsun', widthFactor: 1 } as never
    )
    // Same stamp AcTrGroup puts on every glyph child of an INSERT / TABLE.
    this.userData.meshGlyphBatchObjectId = batchObjectId
  }

  exposeAttachRendered(rendered: MTextObject) {
    this.attachRendered(rendered)
  }

  protected getDrawPosition() {
    return { x: 0, y: 0, z: 0 }
  }

  protected renderSync(_renderer: AcTrMTextRenderer): MTextObject {
    return new THREE.Group() as unknown as MTextObject
  }

  protected async renderAsync(
    _renderer: AcTrMTextRenderer
  ): Promise<MTextObject> {
    return new THREE.Group() as unknown as MTextObject
  }

  protected describeRenderFailure() {
    return 'test'
  }
}

function renderedAt(x: number): MTextObject {
  const rendered = new THREE.Group() as THREE.Group & { box: THREE.Box3 }
  rendered.position.set(x, 0, 0)
  rendered.box = new THREE.Box3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(5, 2, 0)
  )
  return rendered as unknown as MTextObject
}

function countVisibleInstances(root: THREE.Object3D): number {
  let count = 0
  const matrix = new THREE.Matrix4()
  const scale = new THREE.Vector3()
  root.traverse(obj => {
    const mesh = obj as THREE.InstancedMesh
    if (!mesh.isInstancedMesh) return
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      scale.setFromMatrixScale(matrix)
      if (scale.x !== 0) count++
    }
  })
  return count
}

describe('AcTrGlyphEntity mesh glyphs sharing one batch object id', () => {
  afterAll(() => {
    mockBatch.dispose()
    mockGeometry.dispose()
    mockMaterial.dispose()
  })

  it('keeps every cell text of a table when siblings attach', () => {
    const root = new THREE.Group()
    const texts = [0, 10, 20].map(() => new AcTrTestGlyphEntity('TABLE'))
    texts.forEach(text => root.add(text))

    texts.forEach((text, i) => text.exposeAttachRendered(renderedAt(i * 10)))
    expect(mockBatch.placementCount).toBe(3)

    mockBatch.flush(root)
    expect(countVisibleInstances(root)).toBe(3)

    // A late font slice rebuilds one cell: only its own glyphs are replaced.
    texts[1].exposeAttachRendered(renderedAt(15))
    mockBatch.flush(root)
    expect(countVisibleInstances(root)).toBe(3)
  })
})
