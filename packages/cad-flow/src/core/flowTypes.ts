import type { AcDbDatabase } from '@mlightcad/data-model'

/**
 * The subset of `../flow`'s `Drawing` that the ported extractors use: an
 * `AcDbDatabase` plus a file name for reports.
 */
export interface FlowDrawing {
  database: AcDbDatabase
  fileName: string
}

/** Alias used by the ported `../flow` entities module. */
export type Drawing = FlowDrawing
