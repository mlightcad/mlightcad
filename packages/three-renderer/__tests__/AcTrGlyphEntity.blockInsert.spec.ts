import {
  MESH_GLYPH_PLACEMENTS_USERDATA,
  type MTextObject
} from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

const mockEnqueuedWorldMatrices: THREE.Matrix4[] = []
const mockPlacementsKey = MESH_GLYPH_PLACEMENTS_USERDATA

jest.mock('../src/renderer/AcTrMTextRenderer', () => ({
  AcTrMTextRenderer: {
    getInstance: jest.fn(() => ({
      getMeshGlyphInstancing: () => true,
      // Bakes placements with the world matrices of their nodes, as the real
      // enqueueMeshGlyphPlacementsFromObject does.
      enqueueMeshGlyphPlacementsFromObject: (object: THREE.Object3D) => {
        object.updateMatrixWorld(true)
        object.traverse(node => {
          if (node.userData[mockPlacementsKey]) {
            mockEnqueuedWorldMatrices.push(node.matrixWorld.clone())
          }
        })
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
  constructor() {
    super(
      new AcTrRenderContext(new AcTrStyleManager(), unbatchPolicy),
      { color: 7, layer: '0' } as never,
      { font: 'txt', widthFactor: 1 } as never
    )
    this.userData.meshGlyphBatchObjectId = 'TEXT'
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

describe('AcTrGlyphEntity mesh glyphs in a block insert', () => {
  beforeEach(() => {
    mockEnqueuedWorldMatrices.length = 0
  })

  it('does not recompute the matrices of the other objects of the block', () => {
    const { insert, glyph, rendered } = createInsertWithText()
    const siblings: THREE.Object3D[] = []
    for (let i = 0; i < 200; i++) {
      const sibling = new THREE.Object3D()
      sibling.position.set(i, 0, 0)
      insert.add(sibling)
      siblings.push(sibling)
    }
    insert.updateMatrixWorld(true)
    const spies = siblings.flatMap(sibling => [
      jest.spyOn(sibling, 'updateMatrixWorld'),
      jest.spyOn(sibling, 'updateWorldMatrix')
    ])

    glyph.exposeAttachRendered(rendered)

    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
    }
    expect(mockEnqueuedWorldMatrices).toHaveLength(1)
    expectMatrixClose(mockEnqueuedWorldMatrices[0], insert.matrixWorld)
  })

  it('places the glyphs with the current matrix of the parent', () => {
    const { root, insert, glyph, rendered } = createInsertWithText()
    // The insert matrix changed after its world matrix was last computed,
    // and nothing flags it for update.
    insert.matrixAutoUpdate = false
    insert.matrix.compose(
      new THREE.Vector3(-300, 50, 0),
      new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        Math.PI / 6
      ),
      new THREE.Vector3(4, 4, 1)
    )
    insert.matrixWorldNeedsUpdate = false

    glyph.exposeAttachRendered(rendered)

    const insertWorld = new THREE.Matrix4().multiplyMatrices(
      root.matrixWorld,
      insert.matrix
    )
    expectMatrixClose(insert.matrixWorld, insertWorld)
    expect(mockEnqueuedWorldMatrices).toHaveLength(1)
    expectMatrixClose(mockEnqueuedWorldMatrices[0], insertWorld)
  })
})

/**
 * root (translated) > insert (scaled) > glyph entity > rendered text carrying
 * one 4 x 2 glyph placement at (10, 20).
 */
function createInsertWithText() {
  const root = new THREE.Object3D()
  root.position.set(1000, 2000, 0)
  const insert = new THREE.Object3D()
  insert.scale.set(2, 2, 1)
  root.add(insert)

  const glyph = new AcTrTestGlyphEntity()
  insert.add(glyph)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0, 4, 0, 0, 4, 2, 0, 0, 2, 0], 3)
  )
  const rendered = new THREE.Group() as unknown as MTextObject
  ;(rendered as THREE.Object3D & { box: THREE.Box3 }).box = new THREE.Box3(
    new THREE.Vector3(10, 20, 0),
    new THREE.Vector3(14, 22, 0)
  )
  rendered.userData[MESH_GLYPH_PLACEMENTS_USERDATA] = [
    {
      geometry,
      matrixElements: new Float32Array(
        new THREE.Matrix4().makeTranslation(10, 20, 0).elements
      )
    }
  ]
  rendered.userData.meshGlyphMaterial = new THREE.MeshBasicMaterial()
  root.updateMatrixWorld(true)
  return { root, insert, glyph, rendered }
}

function expectMatrixClose(actual: THREE.Matrix4, expected: THREE.Matrix4) {
  actual.elements.forEach((value, i) =>
    expect(value).toBeCloseTo(expected.elements[i], 6)
  )
}
