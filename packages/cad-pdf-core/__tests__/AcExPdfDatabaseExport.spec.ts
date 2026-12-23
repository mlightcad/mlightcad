/**
 * PDF export must temporarily omit no-plot layers by default so output matches
 * AutoCAD plot even when the database was opened with on-screen defaults
 * (drawNoPlotLayers: true).
 */
jest.mock('@mlightcad/pdf-renderer', () => {
  const actual = jest.requireActual('@mlightcad/pdf-renderer') as object
  return {
    ...actual,
    exportDatabaseToPdf: jest.fn(
      async (database: { drawNoPlotLayers: boolean }) => {
        observedDuringExport = database.drawNoPlotLayers
        return new Uint8Array([1, 2, 3])
      }
    )
  }
})

import {
  AcDbDatabase,
  acdbHostApplicationServices
} from '@mlightcad/data-model'
import type { AcPdfGlyphProvider } from '@mlightcad/pdf-renderer'

import { acexPdfExportDatabase } from '../src/index'

const stubGlyphs = {} as AcPdfGlyphProvider

let observedDuringExport: boolean | undefined

describe('acexPdfExportDatabase drawNoPlotLayers', () => {
  beforeEach(() => {
    observedDuringExport = undefined
  })

  it('omits no-plot layers by default and restores the prior policy', async () => {
    const database = new AcDbDatabase()
    ;(database as unknown as { _drawNoPlotLayers: boolean })._drawNoPlotLayers =
      true
    acdbHostApplicationServices().workingDatabase = database

    await acexPdfExportDatabase(database, { glyphProvider: stubGlyphs })

    expect(observedDuringExport).toBe(false)
    expect(database.drawNoPlotLayers).toBe(true)
  })

  it('keeps no-plot layers when drawNoPlotLayers is true', async () => {
    const database = new AcDbDatabase()
    ;(database as unknown as { _drawNoPlotLayers: boolean })._drawNoPlotLayers =
      false
    acdbHostApplicationServices().workingDatabase = database

    await acexPdfExportDatabase(database, {
      drawNoPlotLayers: true,
      glyphProvider: stubGlyphs
    })

    expect(observedDuringExport).toBe(true)
    expect(database.drawNoPlotLayers).toBe(false)
  })
})
