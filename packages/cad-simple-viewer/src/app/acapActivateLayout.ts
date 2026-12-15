import {
  type AcDbDatabase,
  acdbHostApplicationServices,
  type AcDbObjectId
} from '@mlightcad/data-model'

/**
 * Activates a Model/layout tab for UI, find, and CLI.
 *
 * Prefer AutoCAD **CTAB** (`database.ctab`) so SETVAR and idle UI share one
 * path; {@link AcApDocManager} bridges CTAB → `layoutSwitched` for the view.
 *
 * While a command transaction is recording, CTAB updates `currentSpaceId`
 * immediately but defers `sysVarChanged` until commit — so the bridge would
 * leave the canvas on the old layout, and the switch would fold into that
 * command's undo mark. In that case fall back to
 * {@link AcDbLayoutManager.setCurrentLayoutBtrId}, which fires `layoutSwitched`
 * immediately without recording CTAB.
 *
 * @param database - Drawing whose layout tab should change.
 * @param blockTableRecordId - Layout block table record id.
 * @returns `true` when the layout switch succeeded.
 */
export function acapActivateLayoutByBtrId(
  database: AcDbDatabase,
  blockTableRecordId: AcDbObjectId
): boolean {
  const layout = database.objects.layout.getBtrIdAt(blockTableRecordId)
  if (!layout?.layoutName) return false

  if (database.transactionManager?.isRecording?.()) {
    return acdbHostApplicationServices().layoutManager.setCurrentLayoutBtrId(
      blockTableRecordId,
      database
    )
  }

  try {
    database.ctab = layout.layoutName
  } catch {
    return false
  }
  // CTAB updates currentSpaceId synchronously; the DocManager bridge then
  // fires layoutSwitched for the view.
  return true
}

/**
 * Activates a Model/layout tab by layout name (AutoCAD CTAB value).
 *
 * @param database - Drawing whose layout tab should change.
 * @param layoutName - Layout name (case-insensitive, like SETVAR CTAB).
 * @returns `true` when the named layout is active.
 */
export function acapActivateLayoutByName(
  database: AcDbDatabase,
  layoutName: string
): boolean {
  const name = String(layoutName ?? '').trim()
  if (!name) return false

  const layout = acapFindLayoutByName(database, name)
  if (!layout?.blockTableRecordId) return false
  return acapActivateLayoutByBtrId(database, layout.blockTableRecordId)
}

function acapFindLayoutByName(database: AcDbDatabase, layoutName: string) {
  const needle = layoutName.toLowerCase()
  for (const layout of database.objects.layout.newIterator()) {
    if (layout.layoutName?.toLowerCase() === needle) return layout
  }
  return undefined
}
