jest.mock('@mlightcad/cad-simple-viewer', () => ({
  AcApSettingManager: { instance: { fontMapping: {} } }
}))

import type { AcApContext } from '@mlightcad/cad-simple-viewer'
import {
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLine,
  AcDbLinetypeTableRecord,
  AcGeCircArc3d,
  AcGeEllipseArc3d,
  AcGePoint3d,
  AcGeVector3d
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

describe('SVG linetype with gaps only', () => {
  const center = new AcGePoint3d(0, 0, 0)
  const normal = new AcGeVector3d(0, 0, 1)
  const major = new AcGeVector3d(1, 0, 0)

  it.each<[string, (renderer: AcSvgRenderer) => AcSvgEntity]>([
    [
      'line',
      renderer =>
        renderer.lines([new AcGePoint3d(1, 2, 0), new AcGePoint3d(9, 5, 0)])
    ],
    [
      'line segments',
      renderer =>
        renderer.lineSegments(
          new Float32Array([1, 2, 0, 9, 5, 0]),
          3,
          new Uint16Array([0, 1])
        )
    ],
    [
      'arc',
      renderer =>
        renderer.circularArc(new AcGeCircArc3d(center, 5, 0, 2, normal))
    ],
    [
      'elliptical arc',
      renderer =>
        renderer.ellipticalArc(
          new AcGeEllipseArc3d(center, normal, major, 5, 3, 0, 2)
        )
    ]
  ])('does not draw a %s but keeps its extents', (_, draw) => {
    const renderer = new AcSvgRenderer()
    const solid = draw(renderer)
    const { lineType } = renderer.subEntityTraits
    const pattern = [{ elementLength: -2, elementTypeFlag: 0 }]
    renderer.subEntityTraits.lineType = { ...lineType, pattern }
    const hidden = draw(renderer)

    expect(solid.svg).toContain('stroke=')
    expect(hidden.svg).toBe('')
    expect(hidden.box.isEmpty()).toBe(false)
    expect(hidden.box).toEqual(solid.box)
  })
  it.each<[string, (r: AcSvgRenderer) => string | Promise<string>]>([
    ['export', renderer => renderer.export()],
    ['exportAsync', renderer => renderer.exportAsync()]
  ])('counts a hidden line for the viewBox: %s', async (_, exportSvg) => {
    const draw = (elementLength: number) => {
      const renderer = new AcSvgRenderer()
      renderer.lines([new AcGePoint3d(0, 0, 0), new AcGePoint3d(9, 9, 0)])
      const { lineType } = renderer.subEntityTraits
      const pattern = [{ elementLength, elementTypeFlag: 0 }]
      renderer.subEntityTraits.lineType = { ...lineType, pattern }
      renderer.lines([new AcGePoint3d(9, 0, 0), new AcGePoint3d(300, 0, 0)])
      return exportSvg(renderer)
    }
    const viewBox = (svg: string) => svg.match(/viewBox="(.*?)"/)![1]
    const hidden = await draw(-2)

    expect(hidden.match(/<path/g)).toHaveLength(1)
    expect(viewBox(hidden)).toBe(viewBox(await draw(2)))
  })
})
