import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLine,
  AcDbMText,
  AcGePoint3d
} from '@mlightcad/data-model'

import { acapCollectFontDependentEntities } from '../src/util/AcApCollectFontDependentEntities'

function addLine(db: AcDbDatabase) {
  const line = new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(10, 0, 0))
  db.tables.blockTable.modelSpace.appendEntity(line)
  return line
}

describe('acapCollectFontDependentEntities', () => {
  let db: AcDbDatabase

  beforeEach(() => {
    db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
  })

  it('collects model-space text and skips plain linework', () => {
    const line = addLine(db)
    const mtext = new AcDbMText()
    mtext.contents = 'Title'
    db.tables.blockTable.modelSpace.appendEntity(mtext)

    const collected = acapCollectFontDependentEntities(db)
    const ids = collected.map(entity => entity.objectId)
    expect(ids).toContain(mtext.objectId)
    expect(ids).not.toContain(line.objectId)
  })

  it('collects inserts whose blocks contain text', () => {
    const title = new AcDbBlockTableRecord({ name: 'TitleBlock' })
    db.tables.blockTable.add(title)
    const label = new AcDbMText()
    label.contents = 'Sheet'
    title.appendEntity(label)

    const insert = new AcDbBlockReference('TitleBlock')
    db.tables.blockTable.modelSpace.appendEntity(insert)

    const ids = acapCollectFontDependentEntities(db).map(
      entity => entity.objectId
    )
    expect(ids).toContain(insert.objectId)
  })

  it('skips inserts whose blocks contain only linework', () => {
    const frame = new AcDbBlockTableRecord({ name: 'Frame' })
    db.tables.blockTable.add(frame)
    frame.appendEntity(
      new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(5, 0, 0))
    )

    const insert = new AcDbBlockReference('Frame')
    db.tables.blockTable.modelSpace.appendEntity(insert)
    addLine(db)

    const ids = acapCollectFontDependentEntities(db).map(
      entity => entity.objectId
    )
    expect(ids).not.toContain(insert.objectId)
  })
})
