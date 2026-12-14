import {
  AcDbBlockTableRecord,
  type AcDbDatabase
} from '@mlightcad/data-model'

import { acapBlockEditSession } from './AcApBlockEditSession.js'

/**
 * Block table record that should receive newly created entities.
 *
 * Prefer the active Block Editor definition when a BEDIT session is open;
 * otherwise the database's {@link AcDbDatabase.currentSpaceId} (model or
 * paper); finally fall back to model space.
 */
export function acapActiveSpace(db: AcDbDatabase): AcDbBlockTableRecord {
  const session = acapBlockEditSession.session
  if (session && session.database === db) {
    const record = db.tables.blockTable.getAt?.(session.blockName)
    if (record) return record
    const byId = db.getObjectById?.(session.blockBtrId)
    if (byId instanceof AcDbBlockTableRecord) return byId
  }

  // Partial test stubs may omit getObjectById / currentSpaceId; fall back.
  const current = db.getObjectById?.(db.currentSpaceId)
  if (current instanceof AcDbBlockTableRecord) return current

  return db.tables.blockTable.modelSpace
}
