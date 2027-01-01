/**
 * @jest-environment jsdom
 */
const mockEditor = {
  showMessage: jest.fn(),
  getString: jest.fn()
}

jest.mock('../src/app/AcApDocManager', () => ({
  AcApDocManager: { instance: { editor: mockEditor } }
}))

jest.mock('../src/i18n', () => ({
  AcApI18n: {
    t: (key: string) => key
  }
}))

import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  acdbHostApplicationServices
} from '@mlightcad/data-model'

import { acapBlockEditSession } from '../src/command/block/AcApBlockEditSession'
import { AcApDashBEditCmd } from '../src/command/block/AcApDashBEditCmd'
import { AcEdPromptStatus } from '../src/editor/input/prompt/AcEdPromptStatus'

describe('AcApDashBEditCmd', () => {
  let db: AcDbDatabase
  let enter: jest.SpyInstance
  let isActive: jest.SpyInstance

  beforeEach(() => {
    db = new AcDbDatabase()
    db.createDefaultData()
    acdbHostApplicationServices().workingDatabase = db
    for (const name of ['Door', 'Window']) {
      const record = new AcDbBlockTableRecord()
      record.name = name
      db.tables.blockTable.add(record)
    }
    mockEditor.showMessage.mockReset()
    mockEditor.getString.mockReset()
    mockEditor.getString.mockResolvedValue({ status: AcEdPromptStatus.Cancel })
    enter = jest
      .spyOn(acapBlockEditSession, 'enter')
      .mockReturnValue({ ok: true })
    isActive = jest
      .spyOn(acapBlockEditSession, 'isActive', 'get')
      .mockReturnValue(false)
    acapBlockEditSession.setPreferredBlockName(undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  const run = (ids: string[]) =>
    new AcApDashBEditCmd().execute({
      doc: { database: db },
      view: { selectionSet: { ids } }
    } as never)

  const addInsert = (name: string) => {
    const insert = new AcDbBlockReference(name)
    db.tables.blockTable.modelSpace.appendEntity(insert)
    return insert.objectId
  }

  const openedName = () => enter.mock.calls[0]?.[1].blockName

  test('opens the preselected block without prompting', async () => {
    await run([addInsert('Door')])

    expect(openedName()).toBe('Door')
    expect(mockEditor.getString).not.toHaveBeenCalled()
  })

  test('uses the queued name when nothing is selected', async () => {
    acapBlockEditSession.setPreferredBlockName('Window')
    await run([])

    expect(openedName()).toBe('Window')
    expect(mockEditor.getString).not.toHaveBeenCalled()
  })

  test('prompts when there is no selection and no queued name', async () => {
    await run([])

    expect(mockEditor.getString).toHaveBeenCalledTimes(1)
    expect(enter).not.toHaveBeenCalled()
  })

  test('prefers the selection and still consumes the queued name', async () => {
    acapBlockEditSession.setPreferredBlockName('Window')
    await run([addInsert('Door')])

    expect(openedName()).toBe('Door')
    expect(acapBlockEditSession.getPreferredBlockName()).toBeUndefined()
  })

  test('drops the queued name when the Block Editor is already open', async () => {
    isActive.mockReturnValue(true)
    acapBlockEditSession.setPreferredBlockName('Window')
    await run([])

    expect(enter).not.toHaveBeenCalled()
    expect(acapBlockEditSession.getPreferredBlockName()).toBeUndefined()
  })
})
