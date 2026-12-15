jest.mock(
  '@mlightcad/mtext-input-box',
  () => ({
    MTextInputBox: class MockMTextInputBox {}
  }),
  { virtual: true }
)

jest.mock('../src/view/AcTrView2d', () => ({
  AcTrView2d: class AcTrView2d {}
}))

import {
  AcCmColor,
  AcCmEventManager,
  AcDbDatabase,
  AcDbLayerTableRecord
} from '@mlightcad/data-model'

import { AcApContext } from '../src/app/AcApContext'
import type { AcApDocument } from '../src/app/AcApDocument'
import type { AcEdBaseView } from '../src/editor/view/AcEdBaseView'

function createViewStub() {
  return {
    addEntity: jest.fn(),
    updateEntity: jest.fn(),
    updateEntityVisibility: jest.fn().mockReturnValue(true),
    removeEntity: jest.fn(),
    hasEntity: jest.fn().mockReturnValue(false),
    addLayer: jest.fn(),
    updateLayer: jest.fn(),
    addLayout: jest.fn(),
    highlight: jest.fn(),
    unhighlight: jest.fn(),
    selectionSet: {
      events: {
        selectionAdded: new AcCmEventManager(),
        selectionRemoved: new AcCmEventManager()
      }
    }
  }
}

describe('AcApContext layer resume', () => {
  it('replays the layer table into the view on resume after suspended open', () => {
    const db = new AcDbDatabase()
    const wall = new AcDbLayerTableRecord({
      name: 'Wall',
      standardFlags: 0,
      linetype: 'Continuous',
      lineWeight: 0,
      isOff: false,
      color: new AcCmColor(),
      isPlottable: true
    })
    db.tables.layerTable.add(wall)

    const view = createViewStub()
    const doc = { database: db } as unknown as AcApDocument
    const context = new AcApContext(view as unknown as AcEdBaseView, doc)

    // Layers added while the context was constructed already forwarded once.
    view.addLayer.mockClear()

    context.suspend()
    const missed = new AcDbLayerTableRecord({
      name: 'Center',
      standardFlags: 0,
      linetype: 'Continuous',
      lineWeight: 0,
      isOff: false,
      color: new AcCmColor(),
      isPlottable: true
    })
    db.tables.layerTable.add(missed)
    expect(view.addLayer).not.toHaveBeenCalled()

    context.resume()

    const addedNames = view.addLayer.mock.calls.map(
      (call: [AcDbLayerTableRecord]) => call[0].name
    )
    expect(addedNames).toEqual(expect.arrayContaining(['Wall', 'Center']))

    context.dispose()
  })
})
