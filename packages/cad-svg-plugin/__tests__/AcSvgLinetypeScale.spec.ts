jest.mock('@mlightcad/cad-simple-viewer', () => ({
  AcApSettingManager: { instance: { fontMapping: {} } }
}))

import type { AcApContext } from '@mlightcad/cad-simple-viewer'
import {
  AcDbDatabase,
  AcDbLine,
  AcDbLinetypeTableRecord,
  acdbHostApplicationServices,
  AcGePoint3d
} from '@mlightcad/data-model'

import { AcApSvgConvertor } from '../src/AcApSvgConvertor'
import { AcSvgEntity } from '../src/AcSvgEntity'
import { AcSvgRenderer } from '../src/AcSvgRenderer'

describe('SVG linetype scale', () => {
  it('uses LTSCALE and the scale of the entity, not CELTSCALE', () => {
    const database = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = database
    database.createDefaultData()
    database.ltscale = 4
    database.celtscale = 3
    database.tables.linetypeTable.add(
      new AcDbLinetypeTableRecord({
        name: 'DASH2GAP1',
        standardFlag: 0,
        description: '',
        totalPatternLength: 3,
        pattern: [
          { elementLength: 2, elementTypeFlag: 0 },
          { elementLength: -1, elementTypeFlag: 0 }
        ]
      })
    )
    const line = new AcDbLine(
      new AcGePoint3d(0, 0, 0),
      new AcGePoint3d(60, 0, 0)
    )
    line.lineType = 'DASH2GAP1'
    line.linetypeScale = 0.5
    database.tables.blockTable.modelSpace.appendEntity(line)

    const renderer = new AcSvgRenderer()
    new AcApSvgConvertor().configureRenderer(renderer, {
      doc: { database },
      view: {}
    } as unknown as AcApContext)
    const svg = renderer.export([line.worldDraw(renderer) as AcSvgEntity])

    expect(svg).toContain('stroke-dasharray="4 2"')
  })
})
