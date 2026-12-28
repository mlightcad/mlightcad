import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbEntity,
  AcDbLine,
  AcGePoint3d
} from '@mlightcad/data-model'

const curDocument: { database?: AcDbDatabase } = {}

jest.mock('@mlightcad/cad-simple-viewer', () => ({
  AcApDocManager: { instance: { curDocument } }
}))

import {
  buildCountListGroups,
  collectCountListInstances
} from '../src/composable/useCountList'

describe('collectCountListInstances', () => {
  let db: AcDbDatabase

  const line = () =>
    new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(10, 0, 0))

  const insert = (name: string, x = 0, y = 0) => {
    const reference = new AcDbBlockReference(name)
    reference.position = new AcGePoint3d(x, y, 0)
    return reference
  }

  const block = (name: string, ...content: AcDbEntity[]) => {
    const record = new AcDbBlockTableRecord()
    record.name = name
    db.tables.blockTable.add(record)
    record.appendEntity(content)
  }

  /** Number of instances by block name, for example `A 1, B 2`. */
  const count = () =>
    buildCountListGroups(collectCountListInstances())
      .map(group => `${group.label} ${group.count}`)
      .sort()
      .join(', ')

  beforeEach(() => {
    db = new AcDbDatabase()
    db.createDefaultData()
    curDocument.database = db
  })

  it('counts nested instances', () => {
    block('PART', line())
    block('PAIR', insert('PART'), insert('PART', 20))
    block('ROW', insert('PAIR'), insert('PART'), insert('PAIR', 50))
    db.tables.blockTable.modelSpace.appendEntity([
      insert('ROW'),
      insert('PAIR')
    ])

    expect(count()).toBe('PAIR 3, PART 7, ROW 1')
  })

  it('does not count a block inside its own content', () => {
    block('PART', line())
    block(
      'SELF',
      insert('PART'),
      insert('SELF', 3, 3),
      insert('SELF', 6, 6),
      insert('PART', 20)
    )
    block('A', line(), insert('B', 0, 12))
    block('B', insert('A', 0, 12), line())
    block('HOLDER', insert('SELF'), insert('SELF', 20))
    db.tables.blockTable.modelSpace.appendEntity([
      insert('SELF'),
      insert('A', 20),
      insert('HOLDER', 40)
    ])

    expect(count()).toBe('A 1, B 1, HOLDER 1, PART 6, SELF 3')
  })
})
