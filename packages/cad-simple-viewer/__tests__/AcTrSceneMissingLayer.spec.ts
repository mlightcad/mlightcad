/**
 * @jest-environment jsdom
 */
import { AcCmColor } from '@mlightcad/data-model'
import type { AcTrEntity } from '@mlightcad/three-renderer'
import * as THREE from 'three'

jest.mock('@mlightcad/three-renderer', () => {
  const THREE = require('three')
  const MAX_ABS_DEPTH_Z = 1e8
  return {
    AcTrBatchedGroup: jest.fn().mockImplementation(() => {
      const group = new THREE.Group()
      group.addEntity = jest.fn()
      group.removeEntity = jest.fn()
      group.hasEntity = jest.fn()
      group.setEntityVisible = jest.fn().mockReturnValue(true)
      group.getEntityVisible = jest.fn()
      group.clear = jest.fn()
      group.computeBoundingBox = jest.fn((target: THREE.Box3) => {
        target.min.set(0, 0, 0)
        target.max.set(1, 1, 0)
        return target
      })
      group.appendLineGeometry = jest.fn().mockReturnValue(true)
      group.appendLine2Geometry = jest.fn().mockReturnValue(true)
      group.appendPointGeometry = jest.fn().mockReturnValue(true)
      group.appendMeshGeometry = jest.fn().mockReturnValue(true)
      group.collectPointObjectWorldBoxes = jest.fn(
        (out: Map<string, THREE.Box3> = new Map()) => out
      )
      group.setCompareDisplay = jest.fn()
      group.rerenderPoints = jest.fn()
      return group
    }),
    AcTrCamera: {
      isUsableDepthZ: (z: number) =>
        Number.isFinite(z) && Math.abs(z) <= MAX_ABS_DEPTH_Z
    },
    AcTrDefaultLighting: class {
      private readonly _light = new THREE.AmbientLight()
      addTo(scene: THREE.Scene) {
        if (this._light.parent !== scene) scene.add(this._light)
      }
      setEnabled() {}
      followCamera() {}
    },
    AcTrGroup: class AcTrGroup {},
    AcTrHtmlTransientManager: class {
      clear() {}
    },
    AcTrMTextRenderer: {
      getInstance: () => ({
        intersectMeshGlyphObjectId: () => false,
        removeMeshGlyphInstances: () => undefined
      })
    },
    AcTrPreviewOverlayManager: class {
      clear() {}
    },
    AcTrTransientManager: class {
      clear() {}
    }
  }
})

import { AcTrScene } from '../src/view/AcTrScene'

function createEntity(
  objectId: string,
  layerName: string,
  ownerId = 'model'
): AcTrEntity & { wcsBbox: THREE.Box3 } {
  return {
    objectId,
    layerName,
    ownerId,
    userData: {},
    wcsBbox: new THREE.Box3(
      new THREE.Vector3(1, 1, 0),
      new THREE.Vector3(2, 2, 0)
    )
  } as AcTrEntity & { wcsBbox: THREE.Box3 }
}

describe('AcTrScene missing layer heal', () => {
  it('ensureLayerRegistered creates a scene layer and propagates to layouts', () => {
    const scene = new AcTrScene()
    scene.activeLayoutBtrId = 'model'
    scene.addEmptyLayout('model')

    expect(scene.layers.has('Center')).toBe(false)

    scene.ensureLayerRegistered('Center')

    expect(scene.layers.has('Center')).toBe(true)
    expect(scene.layouts.get('model')?.getLayer('Center')).toBeDefined()
  })

  it('heals an existing layout when scene layers arrive after layout creation', () => {
    const scene = new AcTrScene()
    scene.activeLayoutBtrId = 'model'
    const layout = scene.addEmptyLayout('model')
    expect(layout.getLayer('C-241-1')).toBeUndefined()

    // Bypass addLayer propagation: seed the scene map only, then heal via
    // the idempotent addEmptyLayout path used when owner ids remint on open.
    ;(
      scene as unknown as { _layers: Map<string, { name: string }> }
    )._layers.set('C-241-1', {
      name: 'C-241-1',
      isFrozen: false,
      isOff: false,
      color: new AcCmColor()
    } as never)
    expect(layout.getLayer('C-241-1')).toBeUndefined()

    scene.addEmptyLayout('model')

    expect(layout.getLayer('C-241-1')).toBeDefined()
  })

  it('addLayer applies INSERT freeze when upgrading a thawed stub to frozen', () => {
    const scene = new AcTrScene()
    scene.activeLayoutBtrId = 'model'
    const layout = scene.addEmptyLayout('model')

    // Open-time convert creates visible stubs before the real layer record.
    scene.ensureLayerRegistered('Wall')
    scene.ensureLayerRegistered('DIM')

    const onWall = createEntity('insert-a', 'Wall')
    onWall.userData.insertLayerName = 'Wall'
    const onDim = createEntity('insert-a', 'DIM')
    onDim.userData.insertLayerName = 'Wall'
    scene.addEntity(onWall)
    scene.addEntity(onDim)

    const wall = layout.getLayer('Wall')!
    const dim = layout.getLayer('DIM')!
    jest.spyOn(wall, 'hasEntity').mockReturnValue(true)
    jest.spyOn(dim, 'hasEntity').mockReturnValue(true)
    const dimSetVisible = jest
      .spyOn(dim, 'setEntityVisible')
      .mockReturnValue(true)

    const frozen = {
      name: 'Wall',
      isFrozen: true,
      isOff: false,
      color: new AcCmColor()
    }
    const { touchedObjectIds } = scene.addLayer(frozen)

    expect(wall.visible).toBe(false)
    expect(touchedObjectIds.has('insert-a')).toBe(true)
    expect(dimSetVisible).toHaveBeenCalledWith('insert-a', false)
  })

  it('addEmptyLayout heal updates stub visibility from the scene layer record', () => {
    const scene = new AcTrScene()
    scene.activeLayoutBtrId = 'model'
    const layout = scene.addEmptyLayout('model')

    scene.ensureLayerRegistered('Hidden')
    expect(layout.getLayer('Hidden')!.visible).toBe(true)

    // Replace the stub in the scene map without going through addLayer, then
    // heal via the remint path (same as owner-id remint during open).
    ;(
      scene as unknown as {
        _layers: Map<
          string,
          {
            name: string
            isFrozen: boolean
            isOff: boolean
            color: AcCmColor
          }
        >
      }
    )._layers.set('Hidden', {
      name: 'Hidden',
      isFrozen: false,
      isOff: true,
      color: new AcCmColor()
    })

    scene.addEmptyLayout('model')

    expect(layout.getLayer('Hidden')!.visible).toBe(false)
  })

  it('restores default lights after THREE.Scene.clear()', () => {
    const scene = new AcTrScene()
    const hasLights = () =>
      scene.internalScene.children.some(child => (child as THREE.Light).isLight)

    expect(hasLights()).toBe(true)
    scene.clear()
    expect(hasLights()).toBe(true)
  })
})
