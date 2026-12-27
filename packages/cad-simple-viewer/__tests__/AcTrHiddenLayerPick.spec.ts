jest.mock('../src/editor/input/ui/AcEdMTextEditor', () => ({
  AcEdMTextEditor: { getActiveInputBox: jest.fn(() => null) }
}))

jest.mock('three/examples/jsm/libs/stats.module.js', () => ({
  __esModule: true,
  default: class StatsMock {}
}))

import {
  AcCmColor,
  AcGeBox2d,
  AcGePoint3d,
  AcGiViewport
} from '@mlightcad/data-model'
import {
  AcTrBaseView,
  AcTrRenderer,
  AcTrViewportView
} from '@mlightcad/three-renderer'
import * as THREE from 'three'

import { AcTrView2d } from '../src/view'
import { AcTrLayout } from '../src/view/AcTrLayout'

type LayerState = { isOff?: boolean; isFrozen?: boolean }

function layerInfo(name: string, state: LayerState = {}) {
  return {
    name,
    isOff: false,
    isFrozen: false,
    color: new AcCmColor(),
    ...state
  }
}

/** Adds a horizontal line from (0, y) to (10, y) to the layout. */
function addLine(
  layout: AcTrLayout,
  objectId: string,
  layerName: string,
  y: number
) {
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, y, 0),
    new THREE.Vector3(10, y, 0)
  ])
  layout.addDirectEntity({
    objectId,
    ownerId: 'model',
    layerName,
    visible: true,
    kind: 'lineBasic',
    geometry,
    material: new THREE.LineBasicMaterial(),
    worldOffset: new THREE.Vector3(),
    wcsBbox: new THREE.Box3(
      new THREE.Vector3(0, y, 0),
      new THREE.Vector3(10, y, 0)
    )
  })
}

function createModelLayout() {
  const layout = new AcTrLayout()
  layout.addLayer(layerInfo('GREEN'))
  layout.addLayer(layerInfo('RED'))
  return layout
}

function rayAt(x: number, y: number) {
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(x, y, 10),
    new THREE.Vector3(0, 0, -1)
  )
  raycaster.params.Line.threshold = 0.5
  return raycaster
}

describe('picking an INSERT with one line on a hidden layer', () => {
  function pickBoth(layout: AcTrLayout) {
    return [0, 5].map(y => ({
      hit: layout.isIntersectWith('insert', rayAt(5, y)),
      distance: layout.getIntersectionDistance('insert', rayAt(5, y))
    }))
  }

  const shown = { hit: true, distance: 10 }
  const missed = { hit: false, distance: undefined }

  it.each<[string, LayerState]>([
    ['off', { isOff: true }],
    ['frozen', { isFrozen: true }]
  ])('hits only the visible line while the layer is %s', (_, state) => {
    const layout = createModelLayout()
    addLine(layout, 'insert', 'GREEN', 0)
    addLine(layout, 'insert', 'RED', 5)
    expect(pickBoth(layout)).toEqual([shown, shown])

    layout.updateLayer(layerInfo('RED', state))
    expect(pickBoth(layout)).toEqual([shown, missed])

    layout.updateLayer(layerInfo('RED'))
    expect(pickBoth(layout)).toEqual([shown, shown])
  })
})

describe('picking through a paper-space viewport', () => {
  const renderer = {} as AcTrRenderer

  /** A 40x40 viewport centered at (x, 0) that shows the model 1:1. */
  function createViewportView(id: string, x: number, frozenLayers: string[]) {
    const viewport = new AcGiViewport()
    viewport.id = id
    viewport.centerPoint = new AcGePoint3d(x, 0, 0)
    viewport.width = 40
    viewport.height = 40
    viewport.viewCenter = new AcGePoint3d(0, 0, 0)
    viewport.viewHeight = 40
    viewport.frozenLayers = frozenLayers
    return new AcTrViewportView(
      new AcTrBaseView(renderer, 400, 400),
      viewport,
      renderer
    )
  }

  function createSheet(model: AcTrLayout, viewportViews: AcTrViewportView[]) {
    // The scene hides the model layout while a sheet is active.
    model.visible = false
    const view = Object.create(AcTrView2d.prototype) as AcTrView2d
    Object.assign(view, {
      _scene: {
        activeLayout: new AcTrLayout(),
        modelSpaceLayout: model,
        modelSpaceBtrId: 'model',
        search: () => []
      },
      _layoutViewManager: {
        activeLayoutView: {
          layoutBtrId: 'paper',
          isPlanView: () => true,
          pointToBox: (point: { x: number; y: number }, radius: number) =>
            new AcGeBox2d(
              { x: point.x - radius, y: point.y - radius },
              { x: point.x + radius, y: point.y + radius }
            ),
          resetRaycaster: () => new THREE.Raycaster(),
          viewportViews
        }
      }
    })
    return (x: number, y: number) =>
      view.pick({ x, y }, 0.5).map(hit => [hit.id, hit.viewportId])
  }

  it('skips layers frozen in that viewport only', () => {
    const model = createModelLayout()
    addLine(model, 'green', 'GREEN', 0)
    addLine(model, 'red', 'RED', 5)
    // The viewports overlap: at x = 107 both show the lines, at x = 112 only
    // the second one does.
    const pick = createSheet(model, [
      createViewportView('all', 100, []),
      createViewportView('red-frozen', 104, ['RED'])
    ])

    expect(pick(112, 0)).toEqual([['green', 'red-frozen']])
    expect(pick(112, 5)).toEqual([])
    // Freezing in one viewport must not leak into the others.
    expect(pick(107, 0)).toEqual([
      ['green', 'all'],
      ['green', 'red-frozen']
    ])
    expect(pick(107, 5)).toEqual([['red', 'all']])
    expect(model.getLayer('RED')?.visible).toBe(true)
  })

  it('skips layers that are off everywhere', () => {
    const model = createModelLayout()
    addLine(model, 'red', 'RED', 5)
    const pick = createSheet(model, [createViewportView('all', 100, [])])
    expect(pick(105, 5)).toEqual([['red', 'all']])

    model.updateLayer(layerInfo('RED', { isOff: true }))
    expect(pick(105, 5)).toEqual([])
  })
})
