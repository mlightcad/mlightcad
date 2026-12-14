/**
 * @jest-environment node
 */
import {
  AcDbBlockReference,
  AcDbBlockScaling,
  AcDbDatabase,
  AcDbLine,
  AcDbUnitsValue,
  acdbHostApplicationServices,
  AcGePoint3d
} from '@mlightcad/data-model'

import {
  acapBlockSelectionHasCircularRef,
  acapDefineBlock,
  acapFindLayoutInsertsDependingOnBlock,
  acapValidateBlockName
} from '../src/command/block/AcApDefineBlock'
import { acapRunDatabaseEdit } from '../src/util/AcApDatabaseEdit'

function addLine(db: AcDbDatabase, x0: number, y0: number, x1: number, y1: number) {
  const line = new AcDbLine(
    new AcGePoint3d(x0, y0, 0),
    new AcGePoint3d(x1, y1, 0)
  )
  db.tables.blockTable.modelSpace.appendEntity(line)
  return line
}

describe('acapDefineBlock', () => {
  let db: AcDbDatabase

  beforeEach(() => {
    db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
  })

  test('validates block names', () => {
    expect(acapValidateBlockName(db, '')).toBe('empty')
    expect(acapValidateBlockName(db, 'bad:name')).toBe('invalid')
    expect(acapValidateBlockName(db, '*U1')).toBe('invalid')
    expect(acapValidateBlockName(db, '*Model_Space')).toBe('invalid')

    acapRunDatabaseEdit(db, 'seed', () => {
      acapDefineBlock(db, {
        name: 'Door',
        entities: [addLine(db, 0, 0, 10, 0)],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'retain'
      })
    })
    expect(acapValidateBlockName(db, 'Door')).toBe('exists')
    expect(
      acapValidateBlockName(db, 'Door', { allowExisting: true })
    ).toBeUndefined()
  })

  test('creates a new block and retains source geometry', () => {
    const a = addLine(db, 5, 0, 15, 0)
    const b = addLine(db, 5, 0, 5, 4)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      const result = acapDefineBlock(db, {
        name: 'Widget',
        entities: [a, b],
        basePoint: { x: 5, y: 0, z: 0 },
        retention: 'retain',
        annotative: true,
        blockScaling: AcDbBlockScaling.Any,
        explodability: 0,
        blockInsertUnits: AcDbUnitsValue.Millimeters,
        comments: 'test block'
      })
      expect(result.reference).toBeUndefined()
      expect(result.erasedCount).toBe(0)
      expect(result.record.name).toBe('Widget')
      expect(result.record.annotative).toBe(true)
      expect(result.record.blockScaling).toBe(AcDbBlockScaling.Any)
      expect(result.record.explodability).toBe(0)
      expect(result.record.blockInsertUnits).toBe(AcDbUnitsValue.Millimeters)
      expect(result.record.comments).toBe('test block')
      expect([...result.record.newIterator()]).toHaveLength(2)
    })
    expect([...db.tables.blockTable.modelSpace.newIterator()]).toHaveLength(2)
    expect(db.tables.blockTable.has('Widget')).toBe(true)
  })

  test('convert replaces sources with an insert at the base point', () => {
    const a = addLine(db, 10, 20, 30, 20)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      const result = acapDefineBlock(db, {
        name: 'Conv',
        entities: [a],
        basePoint: { x: 10, y: 20, z: 0 },
        retention: 'convert'
      })
      expect(result.reference).toBeInstanceOf(AcDbBlockReference)
      expect(result.reference!.position.x).toBe(10)
      expect(result.reference!.position.y).toBe(20)
      expect(result.erasedCount).toBe(1)
    })
    const model = [...db.tables.blockTable.modelSpace.newIterator()]
    expect(model).toHaveLength(1)
    expect(model[0]).toBeInstanceOf(AcDbBlockReference)
    expect((model[0] as AcDbBlockReference).blockName).toBe('Conv')
  })

  test('delete removes sources without inserting', () => {
    const a = addLine(db, 0, 0, 1, 0)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      const result = acapDefineBlock(db, {
        name: 'Gone',
        entities: [a],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'delete'
      })
      expect(result.reference).toBeUndefined()
      expect(result.erasedCount).toBe(1)
    })
    expect([...db.tables.blockTable.modelSpace.newIterator()]).toHaveLength(0)
    expect(db.tables.blockTable.has('Gone')).toBe(true)
  })

  test('redefines an existing block and updates inserts', () => {
    const first = addLine(db, 0, 0, 10, 0)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      acapDefineBlock(db, {
        name: 'Redef',
        entities: [first],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'convert',
        blockScaling: AcDbBlockScaling.Any,
        explodability: 0,
        comments: 'original'
      })
    })
    const insert = [...db.tables.blockTable.modelSpace.newIterator()][0] as AcDbBlockReference
    expect(insert.blockName).toBe('Redef')

    const second = addLine(db, 0, 0, 0, 5)
    const third = addLine(db, 0, 5, 5, 5)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      const result = acapDefineBlock(db, {
        name: 'Redef',
        entities: [second, third],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'retain',
        redefine: true,
        comments: 'updated'
      })
      expect(result.redefined).toBe(true)
    })
    const record = db.tables.blockTable.getAt('Redef')!
    expect([...record.newIterator()]).toHaveLength(2)
    expect(record.comments).toBe('updated')
    // Unspecified attrs stay as they were (CLI redefine path).
    expect(record.blockScaling).toBe(AcDbBlockScaling.Any)
    expect(record.explodability).toBe(0)
    expect(db.tables.blockTable.getEntityById(insert.objectId)).toBe(insert)
    expect(acapFindLayoutInsertsDependingOnBlock(db, 'Redef')).toEqual([insert])
  })

  test('redefine without attr options preserves prior BTR settings', () => {
    const first = addLine(db, 0, 0, 1, 0)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      acapDefineBlock(db, {
        name: 'KeepAttrs',
        entities: [first],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'retain',
        annotative: true,
        blockScaling: AcDbBlockScaling.Any,
        explodability: 0,
        blockInsertUnits: AcDbUnitsValue.Millimeters,
        comments: 'keep me'
      })
    })
    const second = addLine(db, 0, 0, 0, 2)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      acapDefineBlock(db, {
        name: 'KeepAttrs',
        entities: [second],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'delete',
        redefine: true,
        annotative: false
      })
    })
    const record = db.tables.blockTable.getAt('KeepAttrs')!
    expect(record.annotative).toBe(false)
    expect(record.blockScaling).toBe(AcDbBlockScaling.Any)
    expect(record.explodability).toBe(0)
    expect(record.blockInsertUnits).toBe(AcDbUnitsValue.Millimeters)
    expect(record.comments).toBe('keep me')
  })

  test('finds nested parent inserts that depend on a redefined block', () => {
    const innerLine = addLine(db, 0, 0, 1, 0)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      acapDefineBlock(db, {
        name: 'Inner',
        entities: [innerLine],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'convert'
      })
    })
    const innerInsert = [
      ...db.tables.blockTable.modelSpace.newIterator()
    ][0] as AcDbBlockReference

    acapRunDatabaseEdit(db, 'BLOCK', () => {
      acapDefineBlock(db, {
        name: 'Outer',
        entities: [innerInsert],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'convert'
      })
    })
    // Direct Inner insert beside Outer (Outer BTR nests Inner).
    const directInner = new AcDbBlockReference('Inner')
    directInner.position = new AcGePoint3d(10, 0, 0)
    db.tables.blockTable.modelSpace.appendEntity(directInner)

    const depending = acapFindLayoutInsertsDependingOnBlock(db, 'Inner')
    expect(depending.map(r => r.blockName).sort()).toEqual(['Inner', 'Outer'])
  })

  test('rejects circular references', () => {
    const line = addLine(db, 0, 0, 1, 0)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      acapDefineBlock(db, {
        name: 'Self',
        entities: [line],
        basePoint: { x: 0, y: 0, z: 0 },
        retention: 'convert'
      })
    })
    const insert = [...db.tables.blockTable.modelSpace.newIterator()][0] as AcDbBlockReference
    expect(acapBlockSelectionHasCircularRef([insert], 'Self')).toBe(true)
    expect(() =>
      acapRunDatabaseEdit(db, 'BLOCK', () => {
        acapDefineBlock(db, {
          name: 'Self',
          entities: [insert],
          basePoint: { x: 0, y: 0, z: 0 },
          retention: 'retain',
          redefine: true
        })
      })
    ).toThrow(/Circular/)
  })

  test('translates geometry so the base point becomes the origin', () => {
    const line = addLine(db, 100, 50, 110, 50)
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      const result = acapDefineBlock(db, {
        name: 'Origin',
        entities: [line],
        basePoint: { x: 100, y: 50, z: 0 },
        retention: 'retain'
      })
      const cloned = [...result.record.newIterator()][0] as AcDbLine
      expect(cloned.startPoint.x).toBeCloseTo(0)
      expect(cloned.startPoint.y).toBeCloseTo(0)
      expect(cloned.endPoint.x).toBeCloseTo(10)
      expect(cloned.endPoint.y).toBeCloseTo(0)
    })
  })
})
