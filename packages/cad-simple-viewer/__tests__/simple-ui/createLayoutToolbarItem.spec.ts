/** Unit tests for the drawing-layout toolbar button and submenu. */

const mockLayouts = [
  {
    layoutName: 'Model',
    tabOrder: 0,
    blockTableRecordId: 'btr-model'
  },
  {
    layoutName: 'Layout1',
    tabOrder: 2,
    blockTableRecordId: 'btr-layout1'
  },
  {
    layoutName: 'Layout2',
    tabOrder: 1,
    blockTableRecordId: 'btr-layout2'
  }
]

let currentSpaceId = 'btr-model'
let ctab = 'Model'

const database = {
  get currentSpaceId() {
    return currentSpaceId
  },
  get ctab() {
    return ctab
  },
  set ctab(value: string) {
    ctab = value
    const layout = mockLayouts.find(
      item => item.layoutName.toLowerCase() === value.toLowerCase()
    )
    if (layout) currentSpaceId = layout.blockTableRecordId
  },
  objects: {
    layout: {
      newIterator: () => mockLayouts,
      getBtrIdAt: (id: string) =>
        mockLayouts.find(layout => layout.blockTableRecordId === id)
    }
  }
}

jest.mock('../../src/app', () => ({
  AcApDocManager: {
    instance: {
      get curDocument() {
        return { database }
      }
    }
  }
}))

import {
  acuiCreateLayoutToolbarChildren,
  acuiCreateLayoutToolbarItem,
  acuiListDocumentLayouts,
  acuiSwitchCurrentLayout
} from '../../src/ui/toolbar/createLayoutToolbarItem'
import { acuiIsDynamicToolbarChildren } from '../../src/ui/toolbar/toolbarItemUtils'

describe('acuiCreateLayoutToolbarItem', () => {
  beforeEach(() => {
    currentSpaceId = 'btr-model'
    ctab = 'Model'
  })

  it('lists layouts including model space ordered by tabOrder', () => {
    expect(acuiListDocumentLayouts().map(layout => layout.name)).toEqual([
      'Model',
      'Layout2',
      'Layout1'
    ])
  })

  it('dedupes alias dictionary keys that share a block table record id', () => {
    mockLayouts.push({
      layoutName: 'Model',
      tabOrder: 0,
      blockTableRecordId: 'btr-model'
    })
    try {
      expect(acuiListDocumentLayouts().map(layout => layout.name)).toEqual([
        'Model',
        'Layout2',
        'Layout1'
      ])
    } finally {
      mockLayouts.pop()
    }
  })

  it('marks the current space as active', () => {
    currentSpaceId = 'btr-layout2'
    const active = acuiListDocumentLayouts().filter(layout => layout.isActive)
    expect(active).toEqual([
      expect.objectContaining({
        name: 'Layout2',
        blockTableRecordId: 'btr-layout2'
      })
    ])
  })

  it('creates a menu parent with a live children getter', () => {
    const item = acuiCreateLayoutToolbarItem()
    expect(item.id).toBe('layout')
    expect(item.childrenUi).toBe('menu')
    expect(acuiIsDynamicToolbarChildren(item)).toBe(true)
    expect(item.children?.map(child => child.label)).toEqual([
      'Model',
      'Layout2',
      'Layout1'
    ])
  })

  it('switches the current layout via CTAB when a submenu item is chosen', () => {
    const children = acuiCreateLayoutToolbarChildren()
    const layout1 = children.find(child => child.label === 'Layout1')
    layout1?.action?.()
    expect(ctab).toBe('Layout1')
    expect(currentSpaceId).toBe('btr-layout1')
  })

  it('highlights the active layout in the submenu', () => {
    currentSpaceId = 'btr-layout1'
    const children = acuiCreateLayoutToolbarChildren()
    expect(
      children.find(child => child.label === 'Layout1')?.toggle?.getValue()
    ).toBe(true)
    expect(
      children.find(child => child.label === 'Model')?.toggle?.getValue()
    ).toBe(false)
  })

  it('sets CTAB from acuiSwitchCurrentLayout', () => {
    acuiSwitchCurrentLayout('btr-layout2')
    expect(ctab).toBe('Layout2')
    expect(currentSpaceId).toBe('btr-layout2')
  })
})
