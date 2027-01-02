import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLine,
  AcGePoint3d,
  AcGiLineWeight
} from '@mlightcad/data-model'
import { FontManager } from '@mlightcad/mtext-renderer'

import { convertDatabaseToSnapshot } from '../src/convertDatabase'
import { fakeShx, REQUIRED_FACES } from './helpers/strictFonts'

function maxExportedLineWidth(
  layouts: { lineBatches: { lineWidth?: number }[] }[]
): number {
  let max = 0
  for (const layout of layouts) {
    for (const batch of layout.lineBatches) {
      if (batch.lineWidth != null && batch.lineWidth > max) {
        max = batch.lineWidth
      }
    }
  }
  return max
}

function createWeightedLineDatabase(lwdisplay: boolean) {
  const db = new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  db.createDefaultData()
  db.lwdisplay = lwdisplay
  const line = new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(60, 0, 0))
  line.lineWeight = AcGiLineWeight.LineWeight211
  db.tables.blockTable.modelSpace.appendEntity(line)
  return db
}

describe('headless HTML lineweight export', () => {
  let fontsDir: string

  beforeEach(async () => {
    jest.spyOn(console, 'info').mockImplementation(() => {})
    FontManager.instance.release()
    fontsDir = await mkdtemp(join(tmpdir(), 'acex-lineweight-'))
    for (const face of [...REQUIRED_FACES, 'simkai']) {
      await writeFile(join(fontsDir, `${face}.shx`), fakeShx())
    }
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    await rm(fontsDir, { recursive: true, force: true })
  })

  async function exportWidths(
    lwdisplay: boolean,
    lineWeight?: 'show' | 'hide' | 'follow'
  ) {
    const snapshot = await convertDatabaseToSnapshot(
      createWeightedLineDatabase(lwdisplay),
      {
        exportLayouts: false,
        fontsDir,
        fontsMode: 'strict-offline',
        lineWeight
      }
    )
    return maxExportedLineWidth(snapshot.layouts)
  }

  it('follows LWDISPLAY when the option is omitted', async () => {
    expect(await exportWidths(false)).toBeLessThanOrEqual(1)
    expect(await exportWidths(true)).toBeGreaterThan(1)
  })

  it('always draws authored widths when lineWeight is show', async () => {
    expect(await exportWidths(false, 'show')).toBeGreaterThan(1)
    expect(await exportWidths(true, 'show')).toBeGreaterThan(1)
  })

  it('always draws hairlines when lineWeight is hide', async () => {
    expect(await exportWidths(false, 'hide')).toBeLessThanOrEqual(1)
    expect(await exportWidths(true, 'hide')).toBeLessThanOrEqual(1)
  })
})
