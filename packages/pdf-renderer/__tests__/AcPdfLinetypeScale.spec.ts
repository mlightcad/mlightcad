import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLine,
  AcDbLinetypeTableRecord,
  AcGeMatrix3d,
  AcGePoint3d
} from '@mlightcad/data-model'
import pako from 'pako'
import { PDFDocument, PDFRawStream } from 'pdf-lib'

import { exportDatabaseToPdf } from '../src/AcPdfExport'
import { AcPdfExportOptions } from '../src/AcPdfExportOptions'
import { AcPdfRenderer } from '../src/renderer/AcPdfRenderer'

/**
 * A drawing with one line, linetype scale 0.5. By default two units on and one
 * off.
 */
function createDashedDatabase(lengths = [2, -1]) {
  const db = new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  db.createDefaultData()
  db.tables.linetypeTable.add(
    new AcDbLinetypeTableRecord({
      name: 'DASH2GAP1',
      standardFlag: 0,
      description: '',
      totalPatternLength: 3,
      pattern: lengths.map(elementLength => ({
        elementLength,
        elementTypeFlag: 0
      }))
    })
  )
  const line = new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(60, 0, 0))
  line.lineType = 'DASH2GAP1'
  line.linetypeScale = 0.5
  db.tables.blockTable.modelSpace.appendEntity(line)
  return db
}

function setPattern(renderer: AcPdfRenderer, lengths: number[]) {
  const { lineType } = renderer.subEntityTraits
  const pattern = lengths.map(elementLength => ({
    elementLength,
    elementTypeFlag: 0
  }))
  renderer.subEntityTraits.lineType = { ...lineType, pattern }
}

async function exportedContent(db: AcDbDatabase, options?: AcPdfExportOptions) {
  return contentOf(await exportDatabaseToPdf(db, options))
}

async function contentOf(pdf: Uint8Array) {
  const doc = await PDFDocument.load(pdf)
  const texts: string[] = []
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue
    let content = object.contents
    try {
      content = pako.inflate(content)
    } catch {
      // Not compressed.
    }
    texts.push(new TextDecoder('latin1').decode(content))
  }
  return texts.join('\n')
}

async function exportedDashes(db: AcDbDatabase, options?: AcPdfExportOptions) {
  const content = await exportedContent(db, options)
  return Array.from(content.matchAll(/\[([\d. ]+)\] \S+ d\b/g), m => m[1])
}

describe('PDF linetype scale', () => {
  it('uses LTSCALE and the scale of the entity, not CELTSCALE', async () => {
    const db = createDashedDatabase()
    db.ltscale = 4
    db.celtscale = 3

    expect(await exportedDashes(db)).toEqual(['4 2'])
  })

  it('still multiplies by an explicit celtscale option', async () => {
    const db = createDashedDatabase()

    expect(await exportedDashes(db, { celtscale: 3 })).toEqual(['3 1.5'])
  })
})

describe('PDF linetype pattern', () => {
  it('writes an even dash array for a pattern with a dash at both ends', async () => {
    const db = createDashedDatabase([4, -2, 1])

    expect(await exportedDashes(db)).toEqual(['2 1 0.5 0'])
  })

  it('starts the line with the gap when the pattern does', async () => {
    const content = await exportedContent(createDashedDatabase([-2, 4]))

    const [, phase] = content.match(/\[2 1\] (\S+) d\b/)!
    expect(+phase).toBeCloseTo(2, 2)
  })

  it('does not join strokes whose dashes start differently', async () => {
    const renderer = new AcPdfRenderer()
    const [entity, other] = [
      [-1, 2],
      [2, -1]
    ].map(lengths => {
      setPattern(renderer, lengths)
      return renderer.lines([
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(60, 0, 0)
      ])
    })
    other.forEachOp(op => entity.addOp(op))
    const content = await contentOf(await renderer.exportAsync([entity]))

    expect(content.match(/\[2 1\] \S+ d\b/g)).toHaveLength(2)
  })

  it.each(['stroke', 'polylines'] as const)(
    'scales the start of the dashes with a block: %s',
    async kind => {
      const renderer = new AcPdfRenderer()
      setPattern(renderer, [-1, 2])
      const entity = renderer.lines([
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(60, 0, 0)
      ])
      if (kind === 'polylines') {
        entity.forEachOp(op => {
          if (op.kind === 'stroke') {
            const data = new Float32Array([2, ...op.points])
            Object.assign(op, { kind, data })
          }
        })
      }
      entity.applyMatrix(new AcGeMatrix3d().makeScale(10, 10, 10))
      const content = await contentOf(await renderer.exportAsync([entity]))

      const [, dash, gap, phase] = content.match(/\[(\S+) (\S+)\] (\S+) d\b/)!
      expect([+dash, +gap]).toEqual([20, 10])
      expect(+phase).toBeCloseTo(20, 1)
    }
  )

  it('draws an invalid pattern as a solid line', async () => {
    const content = await exportedContent(createDashedDatabase([2, 1]))

    expect(content).not.toMatch(/\] \S+ d\b/)
    expect(content.match(/\S+ \S+ l\b/g)).toHaveLength(1)
  })

  it.each([
    ['longer than the pattern', [-2, -1]],
    ['shorter than the pattern', [-400]]
  ])('does not draw a line with gaps only, %s', async (_, lengths) => {
    const content = await exportedContent(createDashedDatabase(lengths))

    expect(content).not.toMatch(/\bl\b/)
  })

  it('keeps the extents of a line that is not drawn', () => {
    const renderer = new AcPdfRenderer()
    setPattern(renderer, [-2])
    const points = [new AcGePoint3d(1, 2, 0), new AcGePoint3d(9, 5, 0)]
    const entities = [
      renderer.lines(points),
      renderer.lineSegments(
        new Float32Array([1, 2, 0, 9, 5, 0]),
        3,
        new Uint16Array([0, 1])
      )
    ]

    for (const entity of entities) {
      const visitor = jest.fn()
      entity.forEachOp(visitor)
      expect(visitor).not.toHaveBeenCalled()
      expect(entity.box.min).toMatchObject({ x: 1, y: 2 })
      expect(entity.box.max).toMatchObject({ x: 9, y: 5 })
    }
  })

  it('does not draw a short gaps-only line whose gaps have stray flags', async () => {
    const db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
    db.createDefaultData()
    db.tables.linetypeTable.add(
      new AcDbLinetypeTableRecord({
        name: 'DASH2GAP1',
        standardFlag: 0,
        description: '',
        totalPatternLength: 2,
        pattern: [
          {
            elementLength: -2,
            elementTypeFlag: 10,
            shapeNumber: 1,
            text: ''
          }
        ]
      })
    )
    const line = new AcDbLine(
      new AcGePoint3d(0, 0, 0),
      new AcGePoint3d(1, 0, 0)
    )
    line.lineType = 'DASH2GAP1'
    db.tables.blockTable.modelSpace.appendEntity(line)

    expect(await exportedContent(db)).not.toMatch(/\bl\b/)
  })

  it('keeps a hidden line inside a block in the page extents', async () => {
    const makeDb = (hidden: boolean) => {
      const db = new AcDbDatabase()
      acdbHostApplicationServices().workingDatabase = db
      db.createDefaultData()
      db.tables.linetypeTable.add(
        new AcDbLinetypeTableRecord({
          name: 'HIDDEN',
          standardFlag: 0,
          description: '',
          totalPatternLength: 2,
          pattern: [{ elementLength: -2, elementTypeFlag: 0 }]
        })
      )
      const block = new AcDbBlockTableRecord()
      block.name = 'MIX'
      block.appendEntity(
        new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(10, 0, 0))
      )
      const far = new AcDbLine(
        new AcGePoint3d(0, 50, 0),
        new AcGePoint3d(400, 80, 0)
      )
      if (hidden) {
        far.lineType = 'HIDDEN'
      }
      block.appendEntity(far)
      db.tables.blockTable.add(block)
      db.tables.blockTable.modelSpace.appendEntity(
        new AcDbBlockReference('MIX')
      )
      return db
    }

    const hiddenPage = await PDFDocument.load(
      await exportDatabaseToPdf(makeDb(true), { fit: 'extents' })
    )
    const visiblePage = await PDFDocument.load(
      await exportDatabaseToPdf(makeDb(false), { fit: 'extents' })
    )
    expect(hiddenPage.getPages()[0].getSize().width).toBeCloseTo(
      visiblePage.getPages()[0].getSize().width
    )
  })
})
