import { AcGeArea2d, AcGePoint2d, AcGePolyline2d } from '@mlightcad/data-model'
import * as THREE from 'three'

import {
  AcTrBatchedGroup,
  actrClearDrawOrderZAllocator,
  actrSetDrawOrderZAllocator
} from '../src/batch/AcTrBatchedGroup'
import { ACTR_DRAW_ORDER_KEY_ATTRIBUTE } from '../src/batch/AcTrDrawOrderKey'
import { AcTrEntity } from '../src/object/AcTrEntity'
import { AcTrRenderer } from '../src/renderer/AcTrRenderer'
import { getMaterialMetadata } from '../src/style/AcTrMaterialMetadata'
import { AcTrCamera } from '../src/viewport/AcTrCamera'

/** Smallest step of the 24-bit depth buffer. */
const DEPTH_UNIT = 2 ** -24

const BEFORE = 0xff0000
const TEXT = 0xffff00
const AFTER = 0x00ff00

function createRenderer() {
  return new AcTrRenderer({
    getSize: (target: THREE.Vector2) => target.set(800, 600)
  } as unknown as THREE.WebGLRenderer)
}

/** Background fill as MTEXT and WIPEOUT draw it. */
function createMask(renderer: AcTrRenderer) {
  const corners = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10]
  ]
  const area = new AcGeArea2d()
  area.add(
    new AcGePolyline2d(
      corners.map(([x, y]) => new AcGePoint2d(x, y)),
      true
    )
  )
  const traits = renderer.subEntityTraits
  traits.isBackgroundFill = true
  const mask = renderer.area(area) as unknown as THREE.Object3D
  traits.isBackgroundFill = false
  return mask
}

function createFill(color: number) {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshBasicMaterial({ color })
  )
}

interface Drawn {
  material: THREE.Material
  /** Draw-order key packed into the batch. */
  order: number
}

/**
 * Packs three objects: one drawn before the mask, one that holds the mask and
 * its text, and one drawn after it.
 *
 * @param earlierObjects - Number of objects that come first in the drawing.
 * @param earlierParts - Parts in front of the mask in its own block.
 * @param mirrored - Use the back-side variant of a mirrored block.
 */
function pack(earlierObjects: number, earlierParts = 0, mirrored = false) {
  let next = earlierObjects
  actrSetDrawOrderZAllocator(() => next++)
  const renderer = createRenderer()
  const mask = createMask(renderer)
  if (mirrored) {
    mask.traverse(node => {
      if (node instanceof THREE.Mesh) {
        node.material = renderer.styleManager.getBackSideVariant(node.material)
      }
    })
  }

  const group = new AcTrBatchedGroup()
  const parts = Array.from({ length: earlierParts }, (_, i) =>
    createFill(i + 1)
  )
  const entities = [
    [createFill(BEFORE)],
    [...parts, mask, createFill(TEXT)],
    [createFill(AFTER)]
  ]
  entities.forEach((children, index) => {
    const entity = new AcTrEntity(renderer.context)
    entity.objectId = `E${index}`
    entity.layerName = '0'
    entity.add(...children)
    group.addEntity(entity)
  })

  const find = (test: (material: THREE.Material) => boolean): Drawn => {
    const found: Drawn[] = []
    group.traverse(node => {
      if (!(node instanceof THREE.Mesh) || !test(node.material)) return
      const orders = node.geometry.getAttribute(ACTR_DRAW_ORDER_KEY_ATTRIBUTE)
      found.push({ material: node.material, order: orders.getX(0) })
    })
    expect(found).toHaveLength(1)
    return found[0]
  }
  const byColor = (color: number) =>
    find(
      material =>
        !getMaterialMetadata(material).isBackgroundFill &&
        (material as THREE.MeshBasicMaterial).color.getHex() === color
    )
  return {
    before: byColor(BEFORE),
    mask: find(material => !!getMaterialMetadata(material).isBackgroundFill),
    text: byColor(TEXT),
    after: byColor(AFTER)
  }
}

/**
 * Depth the GPU stores at one pixel for coplanar geometry at Z = 0: the shift
 * of the draw-order key plus the polygon offset `factor * slope + units * r`.
 *
 * @param tilt - Angle between the view and the plan view, in degrees.
 * @param unitsPerPixel - Drawing units covered by one pixel.
 */
function storedDepth(drawn: Drawn, tilt: number, unitsPerPixel: number) {
  const inner = new THREE.OrthographicCamera()
  new AcTrCamera(inner).fitDepthRange(0, 0)
  const range = inner.far - inner.near
  const slope = (Math.tan((tilt * Math.PI) / 180) * unitsPerPixel) / range
  const { polygonOffset, polygonOffsetFactor, polygonOffsetUnits } =
    drawn.material
  const offset = polygonOffset
    ? polygonOffsetFactor * slope + polygonOffsetUnits * DEPTH_UNIT
    : 0
  return (inner.position.z - drawn.order - inner.near) / range + offset
}

describe('depth of a background mask (MTEXT, WIPEOUT)', () => {
  afterEach(() => actrClearDrawOrderZAllocator())

  it.each([
    ['plan view', 0, 0, 0, 0.05, false],
    ['plan view, block of a large drawing', 60000, 6, 0, 1, false],
    ['tilted view', 0, 0, 30, 1, false],
    ['tilted view of a drawing in millimetres', 0, 0, 10, 50, false],
    ['tilted view, mirrored block', 0, 0, 30, 1, true]
  ])(
    'covers earlier objects only: %s',
    (_name, earlierObjects, earlierParts, tilt, unitsPerPixel, mirrored) => {
      const drawn = pack(earlierObjects, earlierParts, mirrored)
      const [before, mask, text, after] = [
        drawn.before,
        drawn.mask,
        drawn.text,
        drawn.after
      ].map(item => storedDepth(item, tilt, unitsPerPixel))

      // Smaller depth is closer to the viewer. Neighbours have to be more than
      // one step of the depth buffer apart.
      expect(before - mask).toBeGreaterThan(DEPTH_UNIT)
      expect(mask - text).toBeGreaterThan(DEPTH_UNIT)
      expect(text - after).toBeGreaterThan(DEPTH_UNIT)
    }
  )

  it('uses the depth buffer, so the order of batches does not matter', () => {
    const { material } = pack(0).mask
    expect(material.depthTest).toBe(true)
    expect(material.depthFunc).toBe(THREE.LessEqualDepth)
    expect(material.depthWrite).toBe(true)
  })
})
