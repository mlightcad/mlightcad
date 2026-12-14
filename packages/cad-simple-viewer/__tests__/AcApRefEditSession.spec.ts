/**
 * @jest-environment jsdom
 */
import {
  AcDbBlockReference,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLine,
  AcGePoint3d
} from '@mlightcad/data-model'

import { acapDefineBlock } from '../src/command/block/AcApDefineBlock'
import {
  acapBlockReferenceExplodeTransform,
  acapBuildRefEditNestingCandidates,
  acapCanRefEditBlock,
  AcApRefEditSessionManager
} from '../src/command/block/AcApRefEditSession'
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

function createViewStub() {
  const hidden = new Set<string>()
  const updated: unknown[] = []
  return {
    selectionSet: {
      clear() {},
      add() {},
      get count() {
        return 0
      },
      get ids() {
        return [] as string[]
      }
    },
    setEntitySceneVisible(id: string, visible: boolean) {
      if (visible) hidden.delete(id)
      else hidden.add(id)
      return true
    },
    updateEntity(entities: unknown[]) {
      updated.push(...entities)
    },
    hidden,
    updated
  }
}

describe('AcApRefEditSession', () => {
  let db: AcDbDatabase

  beforeEach(() => {
    db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
  })

  test('rejects missing and layout space block names', () => {
    expect(acapCanRefEditBlock(db, '')).toEqual({
      ok: false,
      reason: 'missing'
    })
    expect(acapCanRefEditBlock(db, 'NoSuchBlock')).toEqual({
      ok: false,
      reason: 'missing'
    })
    const modelSpace = db.tables.blockTable.modelSpace
    expect(acapCanRefEditBlock(db, modelSpace.name)).toEqual({
      ok: false,
      reason: 'reserved'
    })
  })

  test('builds nesting candidates for the root insert', () => {
    const a = addLine(db, 0, 0, 10, 0)
    const b = addLine(db, 0, 0, 0, 5)
    let insert!: AcDbBlockReference
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Widget',
        entities: [a, b],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'convert'
      })
      insert = [...db.tables.blockTable.modelSpace.newIterator()].find(
        e => e instanceof AcDbBlockReference
      ) as AcDbBlockReference
    })

    const candidates = acapBuildRefEditNestingCandidates(insert)
    expect(candidates).toHaveLength(1)
    expect(candidates[0].blockName).toBe('Widget')
    expect(
      acapBlockReferenceExplodeTransform(insert).elements
    ).toEqual(candidates[0].toWcs.elements)
  })

  test('enter / save redefines the block from the working set', () => {
    const a = addLine(db, 0, 0, 10, 0)
    const b = addLine(db, 0, 0, 0, 5)
    let insert!: AcDbBlockReference
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Door',
        entities: [a, b],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'convert'
      })
      insert = [...db.tables.blockTable.modelSpace.newIterator()].find(
        e => e instanceof AcDbBlockReference
      ) as AcDbBlockReference
      insert.position = new AcGePoint3d(20, 30, 0)
    })

    const view = createViewStub()
    const context = {
      doc: { database: db, entityService: { eraseEntities() {} } },
      view
    } as never

    const manager = new AcApRefEditSessionManager()
    const started = manager.enter(context, {
      rootInsert: insert,
      blockName: 'Door',
      toWcs: acapBlockReferenceExplodeTransform(insert),
      selectionMethod: 'All',
      displayAttributeDefinitions: false
    })
    expect(started).toBe(true)
    expect(manager.isActive).toBe(true)
    expect(view.hidden.has(insert.objectId)).toBe(true)

    const session = manager.session!
    expect(session.workingSetIds.size).toBe(2)

    // Move one extracted entity, then save.
    const moved = db.tables.blockTable.getEntityById(
      [...session.workingSetIds][0]
    ) as AcDbLine
    moved.startPoint = new AcGePoint3d(
      moved.startPoint.x + 5,
      moved.startPoint.y,
      0
    )

    expect(manager.save(context)).toEqual({ ok: true })
    expect(manager.isActive).toBe(false)
    expect(view.hidden.has(insert.objectId)).toBe(false)

    const record = db.tables.blockTable.getAt('Door')!
    expect([...record.newIterator()]).toHaveLength(2)
  })

  test('nested exclusion preserves non-selected definition geometry on save', () => {
    const a = addLine(db, 0, 0, 10, 0)
    const b = addLine(db, 0, 0, 0, 5)
    let insert!: AcDbBlockReference
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'NestedKeep',
        entities: [a, b],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'convert'
      })
      insert = [...db.tables.blockTable.modelSpace.newIterator()].find(
        e => e instanceof AcDbBlockReference
      ) as AcDbBlockReference
    })

    const view = createViewStub()
    const context = { doc: { database: db }, view } as never
    const manager = new AcApRefEditSessionManager()
    manager.enter(context, {
      rootInsert: insert,
      blockName: 'NestedKeep',
      toWcs: acapBlockReferenceExplodeTransform(insert),
      selectionMethod: 'Nested',
      displayAttributeDefinitions: false
    })

    const session = manager.session!
    const keepId = [...session.workingSetIds][0]
    manager.applyNestedSelection(context, [keepId])
    expect(session.workingSetIds.size).toBe(1)
    expect(session.preservedSources).toHaveLength(1)

    expect(manager.save(context)).toEqual({ ok: true })
    expect([...db.tables.blockTable.getAt('NestedKeep')!.newIterator()]).toHaveLength(
      2
    )
  })

  test('discard restores by erasing extracted clones', () => {
    const a = addLine(db, 0, 0, 8, 0)
    let insert!: AcDbBlockReference
    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Panel',
        entities: [a],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'convert'
      })
      insert = [...db.tables.blockTable.modelSpace.newIterator()].find(
        e => e instanceof AcDbBlockReference
      ) as AcDbBlockReference
    })

    const before = [...db.tables.blockTable.modelSpace.newIterator()].length
    const view = createViewStub()
    const context = {
      doc: { database: db },
      view
    } as never

    const manager = new AcApRefEditSessionManager()
    manager.enter(context, {
      rootInsert: insert,
      blockName: 'Panel',
      toWcs: acapBlockReferenceExplodeTransform(insert),
      selectionMethod: 'All',
      displayAttributeDefinitions: false
    })
    expect(
      [...db.tables.blockTable.modelSpace.newIterator()].length
    ).toBeGreaterThan(before)

    manager.discard(context)
    expect([...db.tables.blockTable.modelSpace.newIterator()]).toHaveLength(
      before
    )
    expect(manager.isActive).toBe(false)
  })
})
