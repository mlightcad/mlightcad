import {
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbMText,
  AcDbText,
  AcDbTextStyleTableRecord
} from '@mlightcad/data-model'

import { acapInferMissingFontType } from '../src/util/AcApInferMissingFontType'

describe('acapInferMissingFontType', () => {
  let db: AcDbDatabase

  beforeEach(() => {
    db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
  })

  it('uses file extensions before drawing context', () => {
    expect(acapInferMissingFontType('romans.shx', { database: db })).toBe('shx')
    expect(acapInferMissingFontType('simfang.ttf', { database: db })).toBe(
      'mesh'
    )
  })

  it('prefers catalog type over CJK name heuristics', () => {
    expect(
      acapInferMissingFontType('hztxt', {
        database: db,
        catalogType: name => (name === 'hztxt' ? 'shx' : undefined)
      })
    ).toBe('shx')
  })

  it('treats Big Fonts and their primaries as SHX', () => {
    db.tables.textStyleTable.add(
      new AcDbTextStyleTableRecord({
        name: 'ff',
        font: 'gbeitc',
        bigFont: 'gbcbig.shx'
      })
    )
    expect(acapInferMissingFontType('gbcbig', { database: db })).toBe('shx')
    expect(acapInferMissingFontType('gbeitc', { database: db })).toBe('shx')
  })

  it('treats empty TrueType style file names as mesh', () => {
    db.tables.textStyleTable.add(
      new AcDbTextStyleTableRecord({
        name: 'Standard',
        font: ''
      })
    )
    db.tables.textStyleTable.add(
      new AcDbTextStyleTableRecord({
        name: 'Annotative',
        font: ''
      })
    )
    expect(acapInferMissingFontType('Standard', { database: db })).toBe('mesh')
    expect(acapInferMissingFontType('Annotative', { database: db })).toBe(
      'mesh'
    )
  })

  it('treats CJK face names and CJK text without a Big Font as mesh', () => {
    db.tables.textStyleTable.add(
      new AcDbTextStyleTableRecord({
        name: '长仿宋',
        font: '长仿宋'
      })
    )
    const text = new AcDbText()
    text.styleName = '长仿宋'
    text.textString = '搪瓷内胆'
    db.tables.blockTable.modelSpace.appendEntity(text)

    expect(acapInferMissingFontType('长仿宋', { database: db })).toBe('mesh')
    expect(acapInferMissingFontType('隶书', { database: db })).toBe('mesh')
  })

  it('reads TrueType descriptors from inline MTEXT fonts', () => {
    const mtext = new AcDbMText()
    mtext.contents = '{\\f长仿宋体|b0|i0|c134|p49;图号}'
    db.tables.blockTable.modelSpace.appendEntity(mtext)

    expect(acapInferMissingFontType('长仿宋体', { database: db })).toBe('mesh')
  })

  it('reads SHX pairs from inline MTEXT fonts', () => {
    const mtext = new AcDbMText()
    mtext.contents = '{\\Fgbeitc,gbcbig|c134;0.5}'
    db.tables.blockTable.modelSpace.appendEntity(mtext)

    expect(acapInferMissingFontType('gbeitc', { database: db })).toBe('shx')
    expect(acapInferMissingFontType('gbcbig', { database: db })).toBe('shx')
  })
})
