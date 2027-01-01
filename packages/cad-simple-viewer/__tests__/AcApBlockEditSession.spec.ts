/**
 * @jest-environment jsdom
 */
import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbDxfCode,
  acdbHostApplicationServices,
  AcDbLine,
  AcDbResultBuffer,
  AcGePoint3d
} from '@mlightcad/data-model'

import { acapActiveSpace } from '../src/command/block/acapActiveSpace'
import {
  acapBlockEditSession,
  acapCanBlockEdit,
  acapGetPreselectedBlockName,
  acapListEditableBlockNames
} from '../src/command/block/AcApBlockEditSession'
import {
  acapSetBlockEditSessionActive,
  acapSetRefEditSessionActive
} from '../src/command/block/acapBlockSessionMutex'
import { acapDefineBlock } from '../src/command/block/AcApDefineBlock'
import { acapRunDatabaseEdit } from '../src/util/AcApDatabaseEdit'

function addLine(
  db: AcDbDatabase,
  x0: number,
  y0: number,
  x1: number,
  y1: number
) {
  const line = new AcDbLine(
    new AcGePoint3d(x0, y0, 0),
    new AcGePoint3d(x1, y1, 0)
  )
  db.tables.blockTable.modelSpace.appendEntity(line)
  return line
}

function createViewStub(db: AcDbDatabase) {
  const modelId = db.tables.blockTable.modelSpace.objectId
  return {
    activeLayoutBtrId: modelId,
    backgroundColor: 0x000000,
    selectionSet: {
      clear() {}
    },
    ensureLayoutView() {},
    ensureLayoutEntitiesLoaded() {},
    updateEntity() {},
    removeEntity() {},
    addEntity() {},
    zoomToFitDrawing() {}
  }
}

describe('AcApBlockEditSession', () => {
  let db: AcDbDatabase

  beforeEach(() => {
    db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
    if (acapBlockEditSession.isActive) {
      acapBlockEditSession.abort()
    }
    acapSetBlockEditSessionActive(false)
    acapSetRefEditSessionActive(false)
  })

  afterEach(() => {
    if (acapBlockEditSession.isActive) {
      acapBlockEditSession.abort()
    }
    acapSetBlockEditSessionActive(false)
    acapSetRefEditSessionActive(false)
  })

  test('rejects reserved and locked names', () => {
    expect(acapCanBlockEdit(db, '')).toEqual({ ok: false, reason: 'empty' })
    expect(acapCanBlockEdit(db, '*Model_Space')).toEqual({
      ok: false,
      reason: 'invalid'
    })
  })

  test('lists editable user blocks', () => {
    const a = addLine(db, 0, 0, 10, 0)
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Widget',
        entities: [a],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'delete'
      })
    })
    expect(acapListEditableBlockNames(db)).toEqual(['Widget'])
  })

  test('resolves the block to edit from the pick-first selection', () => {
    const line = addLine(db, 0, 0, 1, 0)
    const addInsert = (name: string) => {
      const insert = new AcDbBlockReference(name)
      db.tables.blockTable.modelSpace.appendEntity(insert)
      return insert.objectId
    }
    for (const name of ['Door', 'Window']) {
      const source = addLine(db, 0, 0, 10, 0)
      acapRunDatabaseEdit(db, 'seed', () => {
        acapDefineBlock(db, {
          name,
          entities: [source],
          basePoint: { x: 0, y: 0, z: 0 },
          retention: 'delete'
        })
      })
    }
    const door = addInsert('Door')
    const door2 = addInsert('Door')
    const window = addInsert('Window')
    const missing = addInsert('Missing')
    const resolve = (ids: string[]) =>
      acapGetPreselectedBlockName({
        doc: { database: db },
        view: { selectionSet: { ids } }
      } as never)

    expect(resolve([])).toBeUndefined()
    expect(resolve([line.objectId])).toBeUndefined()
    expect(resolve([line.objectId, door])).toBe('Door')
    expect(resolve([door, door2])).toBe('Door')
    expect(resolve([door, window])).toBeUndefined()
    expect(resolve([missing])).toBeUndefined()
  })

  test('resolves a dynamic block insert to its dynamic definition', () => {
    const definition = new AcDbBlockTableRecord()
    definition.name = 'DynDoor'
    db.tables.blockTable.add(definition)
    // Evaluated dynamic inserts reference an anonymous *U representation.
    const anonymous = new AcDbBlockTableRecord()
    anonymous.name = '*U101'
    db.tables.blockTable.add(anonymous)
    const insert = new AcDbBlockReference('*U101')
    db.tables.blockTable.modelSpace.appendEntity(insert)
    const resolve = () =>
      acapGetPreselectedBlockName({
        doc: { database: db },
        view: { selectionSet: { ids: [insert.objectId] } }
      } as never)

    expect(resolve()).toBeUndefined()

    anonymous.setXData(
      new AcDbResultBuffer([
        {
          code: AcDbDxfCode.ExtendedDataRegAppName,
          value: 'AcDbBlockRepBTag'
        },
        { code: AcDbDxfCode.ExtendedDataHandle, value: definition.objectId }
      ])
    )
    expect(resolve()).toBe('DynDoor')
  })

  test('enter / save / closeSave edits an existing block', () => {
    const a = addLine(db, 0, 0, 10, 0)
    const b = addLine(db, 0, 0, 0, 5)
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Door',
        entities: [a, b],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'delete'
      })
    })

    const view = createViewStub(db)
    const context = {
      doc: { database: db },
      view
    } as never

    const started = acapBlockEditSession.enter(context, { blockName: 'Door' })
    expect(started).toEqual({ ok: true })
    expect(acapBlockEditSession.isActive).toBe(true)
    expect(db.currentSpaceId).toBe(
      db.tables.blockTable.getAt('Door')!.objectId
    )
    expect(acapActiveSpace(db).name).toBe('Door')

    const record = db.tables.blockTable.getAt('Door')!
    acapRunDatabaseEdit(db, 'edit', () => {
      record.appendEntity(
        new AcDbLine(new AcGePoint3d(1, 1, 0), new AcGePoint3d(2, 2, 0))
      )
    })
    expect(acapBlockEditSession.session?.dirty).toBe(true)

    expect(acapBlockEditSession.save(context)).toEqual({ ok: true })
    expect(acapBlockEditSession.session?.dirty).toBe(false)
    expect([...record.newIterator()]).toHaveLength(3)

    expect(acapBlockEditSession.closeSave(context)).toEqual({ ok: true })
    expect(acapBlockEditSession.isActive).toBe(false)
    expect(db.currentSpaceId).toBe(db.tables.blockTable.modelSpace.objectId)
  })

  test('discard restores snapshot for existing blocks', () => {
    const a = addLine(db, 0, 0, 10, 0)
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Pane',
        entities: [a],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'delete'
      })
    })

    const view = createViewStub(db)
    const context = {
      doc: { database: db },
      view
    } as never

    expect(acapBlockEditSession.enter(context, { blockName: 'Pane' })).toEqual({
      ok: true
    })

    const record = db.tables.blockTable.getAt('Pane')!
    acapRunDatabaseEdit(db, 'edit', () => {
      for (const entity of [...record.newIterator()]) {
        entity.erase()
      }
      record.appendEntity(
        new AcDbLine(new AcGePoint3d(5, 5, 0), new AcGePoint3d(6, 6, 0))
      )
    })

    expect(acapBlockEditSession.discard(context)).toBe(true)
    expect(acapBlockEditSession.isActive).toBe(false)
    const restored = db.tables.blockTable.getAt('Pane')!
    expect([...restored.newIterator()]).toHaveLength(1)
  })

  test('discard removes unsaved new block definitions', () => {
    const view = createViewStub(db)
    const context = {
      doc: { database: db },
      view
    } as never

    expect(acapBlockEditSession.enter(context, { blockName: 'BrandNew' })).toEqual(
      {
        ok: true
      }
    )
    expect(db.tables.blockTable.getAt('BrandNew')).toBeTruthy()

    expect(acapBlockEditSession.discard(context)).toBe(true)
    expect(db.tables.blockTable.getAt('BrandNew')).toBeUndefined()
  })

  test('saveAs creates a new definition and continues editing it', () => {
    const a = addLine(db, 0, 0, 10, 0)
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Original',
        entities: [a],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'delete'
      })
    })

    const view = createViewStub(db)
    const context = {
      doc: { database: db },
      view
    } as never

    expect(acapBlockEditSession.enter(context, { blockName: 'Original' })).toEqual(
      {
        ok: true
      }
    )
    expect(acapBlockEditSession.saveAs(context, 'Copy')).toEqual({ ok: true })
    expect(acapBlockEditSession.session?.blockName).toBe('Copy')
    expect(db.tables.blockTable.getAt('Copy')).toBeTruthy()
    expect(db.tables.blockTable.getAt('Original')).toBeTruthy()
    acapBlockEditSession.discard(context)
  })

  test('saveAs restores the previous definition to its last-saved snapshot', () => {
    const a = addLine(db, 0, 0, 10, 0)
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Original',
        entities: [a],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'delete'
      })
    })

    const view = createViewStub(db)
    const context = {
      doc: { database: db },
      view
    } as never

    expect(acapBlockEditSession.enter(context, { blockName: 'Original' })).toEqual(
      {
        ok: true
      }
    )

    const original = db.tables.blockTable.getAt('Original')!
    acapRunDatabaseEdit(db, 'edit', () => {
      original.appendEntity(
        new AcDbLine(new AcGePoint3d(1, 1, 0), new AcGePoint3d(2, 2, 0))
      )
    })
    expect([...original.newIterator()]).toHaveLength(2)

    expect(acapBlockEditSession.saveAs(context, 'Copy')).toEqual({ ok: true })
    expect([...db.tables.blockTable.getAt('Copy')!.newIterator()]).toHaveLength(2)
    expect([
      ...db.tables.blockTable.getAt('Original')!.newIterator()
    ]).toHaveLength(1)

    acapBlockEditSession.closeClean(context)
  })

  test('saveAs drops an unsaved new definition after renaming', () => {
    const view = createViewStub(db)
    const context = {
      doc: { database: db },
      view
    } as never

    expect(
      acapBlockEditSession.enter(context, { blockName: 'TempNew' })
    ).toEqual({ ok: true })

    const temp = db.tables.blockTable.getAt('TempNew')!
    acapRunDatabaseEdit(db, 'edit', () => {
      temp.appendEntity(
        new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(3, 0, 0))
      )
    })

    expect(acapBlockEditSession.saveAs(context, 'Kept')).toEqual({ ok: true })
    expect(db.tables.blockTable.getAt('TempNew')).toBeUndefined()
    expect([...db.tables.blockTable.getAt('Kept')!.newIterator()]).toHaveLength(1)

    acapBlockEditSession.closeClean(context)
  })

  test('closeClean leaves entity ids untouched', () => {
    const a = addLine(db, 0, 0, 10, 0)
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Stable',
        entities: [a],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'delete'
      })
    })

    const view = createViewStub(db)
    const context = {
      doc: { database: db },
      view
    } as never

    expect(acapBlockEditSession.enter(context, { blockName: 'Stable' })).toEqual(
      {
        ok: true
      }
    )
    const before = [...db.tables.blockTable.getAt('Stable')!.newIterator()].map(
      e => e.objectId
    )
    expect(acapBlockEditSession.closeClean(context)).toBe(true)
    const after = [...db.tables.blockTable.getAt('Stable')!.newIterator()].map(
      e => e.objectId
    )
    expect(after).toEqual(before)
  })
})
