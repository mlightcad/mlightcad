import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLine,
  acdbSetBlockReferenceSpatialFilter,
  AcGePoint3d
} from '@mlightcad/data-model'
import { FontManager } from '@mlightcad/mtext-renderer'

import { convertDatabaseToSnapshot } from '../src/convertDatabase'
import { fakeShx, REQUIRED_FACES } from './helpers/strictFonts'

describe('headless HTML export of a clipped INSERT', () => {
  let fontsDir: string

  beforeEach(async () => {
    jest.spyOn(console, 'info').mockImplementation(() => {})
    FontManager.instance.release()
    fontsDir = await mkdtemp(join(tmpdir(), 'acex-spatial-clip-'))
    // createDefaultData adds a text style that uses simkai.
    for (const face of [...REQUIRED_FACES, 'simkai']) {
      await writeFile(join(fontsDir, `${face}.shx`), fakeShx())
    }
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    await rm(fontsDir, { recursive: true, force: true })
  })

  it('writes only what is inside the boundary', async () => {
    const db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db
    db.createDefaultData()
    const block = new AcDbBlockTableRecord()
    block.name = 'LINE'
    db.tables.blockTable.add(block)
    block.appendEntity(
      new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(10, 0, 0))
    )
    const insert = new AcDbBlockReference('LINE')
    insert.position = new AcGePoint3d(100, 0, 0)
    db.tables.blockTable.modelSpace.appendEntity(insert)
    acdbSetBlockReferenceSpatialFilter(insert, {
      vertices: [
        { x: 102, y: -1 },
        { x: 105, y: 1 }
      ]
    })

    const { layouts } = await convertDatabaseToSnapshot(db, {
      exportLayouts: false,
      fontsDir,
      fontsMode: 'strict-offline'
    })

    const xs = layouts.flatMap(layout =>
      layout.lineBatches.flatMap(({ positions, offset }) =>
        Array.from(positions)
          .filter((_, i) => i % 3 === 0)
          .map(x => x + offset[0])
      )
    )
    expect(Math.min(...xs)).toBeCloseTo(102)
    expect(Math.max(...xs)).toBeCloseTo(105)
  })
})
