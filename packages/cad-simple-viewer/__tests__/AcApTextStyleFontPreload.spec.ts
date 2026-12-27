import {
  AcDbDatabase,
  AcDbTextStyleTableRecord,
  acdbHostApplicationServices,
  AcGiTextStyle
} from '@mlightcad/data-model'

import {
  collectTextStyleFontNames,
  dedupeFontNames,
  normalizeFontNameKey,
  planTextStyleFontPreload
} from '../src/util/AcApTextStyleFontPreload'

function makeStyle(
  name: string,
  font: string,
  standardFlag = 0
): AcGiTextStyle {
  return {
    name,
    standardFlag,
    fixedTextHeight: 0,
    widthFactor: 1,
    obliqueAngle: 0,
    textGenerationFlag: 0,
    lastHeight: 0,
    font,
    bigFont: '',
    extendedFont: ''
  }
}

describe('AcApTextStyleFontPreload', () => {
  it('collects shape files along with text style fonts', () => {
    const db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
    const table = db.tables.textStyleTable
    table.add(new AcDbTextStyleTableRecord(makeStyle('Notes', 'romans.shx')))
    table.add(new AcDbTextStyleTableRecord(makeStyle('', 'ltypeshp.shx', 1)))

    const keys = collectTextStyleFontNames(db).map(normalizeFontNameKey)

    expect(keys).toContain('romans')
    expect(keys).toContain('ltypeshp')
  })

  it('dedupes font names case-insensitively and strips extensions', () => {
    expect(
      dedupeFontNames(['SimSun', 'simsun.ttf', 'HZTXT', 'hztxt.shx'])
    ).toEqual(['SimSun', 'HZTXT'])
    expect(normalizeFontNameKey('仿宋.ttf')).toBe('仿宋')
  })

  it('awaits style faces on main and warms only style∩preset into workers', () => {
    const plan = planTextStyleFontPreload(
      ['仿宋', 'simsun', 'arial', 'microsoft yahei'],
      ['simsun', 'hztxt', 'simplex', 'amgdt']
    )
    expect(plan.critical).toEqual([
      '仿宋',
      'simsun',
      'arial',
      'microsoft yahei'
    ])
    expect(plan.workerWarm).toEqual(['simsun'])
    expect(plan.background).toEqual(['hztxt', 'simplex', 'amgdt'])
  })

  it('promotes first default when the style table is empty', () => {
    const plan = planTextStyleFontPreload([], ['simsun', 'hztxt', 'amgdt'], {
      firstDefaultFont: 'simsun'
    })
    expect(plan.critical).toEqual(['simsun'])
    expect(plan.workerWarm).toEqual(['simsun'])
    expect(plan.background).toEqual(['hztxt', 'amgdt'])
  })

  it('caps workerWarm so a large preset intersection cannot block convert', () => {
    const plan = planTextStyleFontPreload(
      ['simsun', 'hztxt', 'simplex', 'amgdt', 'txt'],
      ['simsun', 'hztxt', 'simplex', 'amgdt', 'txt', 'romans']
    )
    expect(plan.workerWarm).toEqual(['simsun', 'hztxt', 'simplex'])
    expect(plan.background).toEqual(['romans'])
  })
})
