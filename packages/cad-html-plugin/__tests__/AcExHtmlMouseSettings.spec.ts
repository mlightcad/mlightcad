/** @jest-environment jsdom */

import {
  acexHtmlReadMouseBindings,
  acexHtmlWriteMouseBindings
} from '../src/AcExHtmlMouseSettings'

jest.mock('../src/AcExHtmlSimpleViewerUi', () => ({
  ...jest.requireActual('../../cad-simple-viewer/src/app/AcApMouseBindings'),
  AcApI18n: { t: (key: string) => key },
  AcUiDialog: class AcUiDialog {},
  AcUiMouseBindingsPanel: class AcUiMouseBindingsPanel {}
}))

const STORAGE_KEY = 'mlcad-html-mouse-bindings'

describe('acexHtmlReadMouseBindings', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('clears corrupt storage before falling back to defaults', () => {
    localStorage.setItem(STORAGE_KEY, '{"2d":{"pan":"side"}}')
    const onError = jest.fn()
    const bindings = acexHtmlReadMouseBindings(onError)
    expect(onError).toHaveBeenCalled()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(bindings['2d']).toEqual({
      select: 'left',
      pan: 'middle',
      confirm: 'right'
    })
  })

  it('accepts stored drag-zoom bindings that used to be rejected', () => {
    localStorage.setItem(STORAGE_KEY, '{"2d":{"zoom":"middle"},"3d":{"zoom":"middle"}}')
    const onError = jest.fn()
    const bindings = acexHtmlReadMouseBindings(onError)
    expect(onError).not.toHaveBeenCalled()
    expect(bindings['2d'].zoom).toBe('middle')
    expect(bindings['3d'].zoom).toBe('middle')
    expect(bindings['2d'].pan).toBe('middle')
  })

  it('round-trips valid bindings', () => {
    const value = {
      '2d': { select: 'right', pan: 'left', confirm: 'middle', zoom: 'left' },
      '3d': {
        select: 'left',
        pan: 'right',
        confirm: 'right',
        orbit: 'middle',
        zoom: 'right'
      }
    } as const
    acexHtmlWriteMouseBindings(value)
    expect(acexHtmlReadMouseBindings(jest.fn())).toEqual(value)
  })
})
