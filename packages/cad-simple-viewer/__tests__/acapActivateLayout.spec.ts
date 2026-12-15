/** @jest-environment jsdom */

const mockSetCurrentLayoutBtrId = jest.fn()

jest.mock('@mlightcad/data-model', () => ({
  acdbHostApplicationServices: () => ({
    layoutManager: {
      setCurrentLayoutBtrId: (...args: unknown[]) =>
        mockSetCurrentLayoutBtrId(...args)
    }
  })
}))

import {
  acapActivateLayoutByBtrId,
  acapActivateLayoutByName
} from '../src/app/acapActivateLayout'

const layouts = [
  { layoutName: 'Model', blockTableRecordId: 'btr-model' },
  { layoutName: 'Layout1', blockTableRecordId: 'btr-layout1' }
]

function createDatabase(options?: { recording?: boolean }) {
  let currentSpaceId = 'btr-model'
  let ctab = 'Model'
  const recording = options?.recording ?? false
  const setCtab = jest.fn((value: string) => {
    const layout = layouts.find(
      item => item.layoutName.toLowerCase() === value.toLowerCase()
    )
    if (!layout) throw new Error(`Invalid CTAB value! Layout '${value}'`)
    ctab = layout.layoutName
    currentSpaceId = layout.blockTableRecordId
  })

  return {
    setCtab,
    database: {
      get currentSpaceId() {
        return currentSpaceId
      },
      set currentSpaceId(value: string) {
        currentSpaceId = value
      },
      get ctab() {
        return ctab
      },
      set ctab(value: string) {
        setCtab(value)
      },
      objects: {
        layout: {
          newIterator: () => layouts,
          getBtrIdAt: (id: string) =>
            layouts.find(layout => layout.blockTableRecordId === id)
        }
      },
      transactionManager: {
        isRecording: () => recording
      }
    }
  }
}

describe('acapActivateLayout', () => {
  beforeEach(() => {
    mockSetCurrentLayoutBtrId.mockReset()
    mockSetCurrentLayoutBtrId.mockImplementation(
      (id: string, db: { currentSpaceId: string }) => {
        db.currentSpaceId = id
        return true
      }
    )
  })

  it('sets CTAB when no command transaction is recording', () => {
    const { database, setCtab } = createDatabase()
    expect(acapActivateLayoutByBtrId(database as never, 'btr-layout1')).toBe(
      true
    )
    expect(setCtab).toHaveBeenCalledWith('Layout1')
    expect(mockSetCurrentLayoutBtrId).not.toHaveBeenCalled()
    expect(database.currentSpaceId).toBe('btr-layout1')
  })

  it('uses layoutManager while a command transaction is recording', () => {
    const { database, setCtab } = createDatabase({ recording: true })
    expect(acapActivateLayoutByBtrId(database as never, 'btr-layout1')).toBe(
      true
    )
    expect(setCtab).not.toHaveBeenCalled()
    expect(mockSetCurrentLayoutBtrId).toHaveBeenCalledWith(
      'btr-layout1',
      database
    )
    expect(database.currentSpaceId).toBe('btr-layout1')
  })

  it('resolves layout names case-insensitively', () => {
    const { database, setCtab } = createDatabase()
    expect(acapActivateLayoutByName(database as never, 'layout1')).toBe(true)
    expect(setCtab).toHaveBeenCalledWith('Layout1')
  })

  it('returns false for an unknown layout', () => {
    const { database, setCtab } = createDatabase()
    expect(acapActivateLayoutByName(database as never, 'Missing')).toBe(false)
    expect(setCtab).not.toHaveBeenCalled()
  })
})
