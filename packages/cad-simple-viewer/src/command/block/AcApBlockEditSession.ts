import {
  AcCmEventManager,
  AcDbBlockReference,
  AcDbBlockScaling,
  AcDbBlockTableRecord,
  AcDbBlockTableRecordFlag,
  type AcDbDatabase,
  AcDbDynBlockReference,
  type AcDbEntity,
  type AcDbObjectId,
  AcDbSysVarManager,
  AcDbUnitsValue,
  AcGePoint3d
} from '@mlightcad/data-model'

import type { AcApContext } from '../../app/AcApContext.js'
import { AcApEntityService } from '../../service/AcApEntityService.js'
import { acapRunDatabaseEdit } from '../../util/AcApDatabaseEdit.js'
import {
  acapIsRefEditSessionActive,
  acapSetBlockEditSessionActive
} from './acapBlockSessionMutex.js'
import {
  acapFindLayoutInsertsDependingOnBlock,
  acapValidateBlockName
} from './AcApDefineBlock.js'

/** AutoCAD-ish Block Editor canvas colour (warm grey-yellow). */
export const ACAP_BLOCK_EDITOR_BACKGROUND = 0xc8c8a0

/** Options used when entering the Block Editor. */
export interface AcApBlockEditEnterOptions {
  /** Block definition name to edit or create. */
  blockName: string
}

/** Snapshot of an active Block Editor session. */
export interface AcApBlockEditSessionState {
  /** Database the session was opened against. */
  database: AcDbDatabase
  /** Name of the block definition being edited. */
  blockName: string
  /** Object id of the block table record being edited. */
  blockBtrId: AcDbObjectId
  /** Layout / space id that was current before enter. */
  previousSpaceId: AcDbObjectId
  /** View active layout BTR before enter. */
  previousActiveLayoutBtrId: AcDbObjectId
  /** Canvas background colour before enter. */
  previousBackgroundColor: number
  /**
   * True when enter created a new empty block table record that should be
   * removed on discard if never saved.
   */
  createdNew: boolean
  /** True after the definition differs from the enter-time snapshot. */
  dirty: boolean
  /** MCS entity clones captured at enter (or last BSAVE). */
  snapshot: AcDbEntity[]
}

/** Outcome of {@link AcApBlockEditSessionManager.save} / {@link AcApBlockEditSessionManager.saveAs}. */
export type AcApBlockEditSaveResult =
  | { ok: true }
  | {
      ok: false
      reason:
        | 'inactive'
        | 'missing'
        | 'wrongDatabase'
        | 'locked'
        | 'refedit'
        | 'xref'
        | 'reserved'
        | 'invalid'
        | 'empty'
        | 'exists'
    }

/** Outcome of {@link AcApBlockEditSessionManager.enter}. */
export type AcApBlockEditEnterResult =
  | { ok: true }
  | {
      ok: false
      reason:
        | 'active'
        | 'missing'
        | 'xref'
        | 'reserved'
        | 'invalid'
        | 'empty'
        | 'locked'
        | 'refedit'
    }

/** Fired when a session starts, updates, or ends. */
export interface AcApBlockEditSessionEventArgs {
  /** Active session, or `undefined` when no session is open. */
  session: AcApBlockEditSessionState | undefined
}

/** Minimal view surface required by the Block Editor session. */
export interface AcApBlockEditView {
  activeLayoutBtrId: AcDbObjectId
  backgroundColor: number
  selectionSet: { clear(): void }
  ensureLayoutView(layoutBtrId: AcDbObjectId): void
  ensureLayoutEntitiesLoaded?(
    layoutBtrId: AcDbObjectId,
    options?: { forceIfEmpty?: boolean }
  ): void
  updateEntity(entities: AcDbEntity | AcDbEntity[]): void
  removeEntity?(entity: AcDbEntity | AcDbEntity[]): void
  addEntity?(entity: AcDbEntity | AcDbEntity[]): void
  zoomToFitDrawing?(
    onComplete?: () => void,
    layoutBtrId?: AcDbObjectId
  ): void
}

/**
 * True when `blockName` can be opened in the Block Editor (existing local
 * user block, or a valid new name).
 */
export function acapCanBlockEdit(
  db: AcDbDatabase,
  blockName: string,
  options?: { allowCreate?: boolean }
): AcApBlockEditEnterResult {
  const trimmed = blockName.trim()
  if (!trimmed) return { ok: false, reason: 'empty' }

  if (isBlockEditLocked(db)) {
    return { ok: false, reason: 'locked' }
  }
  if (acapIsRefEditSessionActive()) {
    return { ok: false, reason: 'refedit' }
  }

  const existing = db.tables.blockTable.getAt(trimmed)
  if (existing) {
    if (existing.isXref) return { ok: false, reason: 'xref' }
    const reason = acapValidateBlockName(db, trimmed, { allowExisting: true })
    if (reason === 'xref') return { ok: false, reason: 'xref' }
    if (
      reason === 'reserved' ||
      reason === 'invalid' ||
      reason === 'empty'
    ) {
      return { ok: false, reason: reason === 'empty' ? 'empty' : reason }
    }
    return { ok: true }
  }

  if (options?.allowCreate === false) {
    return { ok: false, reason: 'missing' }
  }
  const createReason = acapValidateBlockName(db, trimmed)
  if (!createReason) return { ok: true }
  if (createReason === 'xref') return { ok: false, reason: 'xref' }
  if (createReason === 'exists') return { ok: true }
  return {
    ok: false,
    reason:
      createReason === 'reserved'
        ? 'reserved'
        : createReason === 'empty'
          ? 'empty'
          : 'invalid'
  }
}

/**
 * Reads BLOCKEDITLOCK when present; missing sysvar is treated as unlocked (0).
 */
export function isBlockEditLocked(db: AcDbDatabase): boolean {
  try {
    // Optional sysvar — not all host builds register it.
    const raw = AcDbSysVarManager.instance().getVar('BLOCKEDITLOCK', db)
    if (raw == null) return false
    const n = typeof raw === 'number' ? raw : Number(raw)
    return Number.isFinite(n) && n !== 0
  } catch {
    return false
  }
}

/**
 * Manages a single Block Editor session (AutoCAD BEDIT / BSAVE / BCLOSE).
 *
 * Unlike REFEDIT, the session switches the current space to the block
 * definition itself so draw/modify commands author the definition at its
 * origin in an isolated environment.
 */
export class AcApBlockEditSessionManager {
  private _session: AcApBlockEditSessionState | undefined
  private _preferredBlockName: string | undefined
  private _dirtyListener:
    | ((args: {
        entity: AcDbEntity | AcDbEntity[]
        database: AcDbDatabase
      }) => void)
    | undefined
  private _eraseListener:
    | ((args: {
        entity: AcDbEntity | AcDbEntity[]
        database: AcDbDatabase
      }) => void)
    | undefined
  private _modifyListener:
    | ((args: {
        entity: AcDbEntity | AcDbEntity[]
        database: AcDbDatabase
      }) => void)
    | undefined
  private _boundDb: AcDbDatabase | undefined
  /**
   * Restores {@link AcDbBlockTableRecord.appendEntity} after a session ends.
   * Used so Block Editor appends notify the viewer even on data-model builds
   * that only emit `entityAppended` for model/paper spaces.
   */
  private _appendPatch:
    | {
        record: AcDbBlockTableRecord
        original: AcDbBlockTableRecord['appendEntity']
      }
    | undefined

  readonly events = {
    sessionChanged: new AcCmEventManager<AcApBlockEditSessionEventArgs>()
  }

  /** Active session, if any. */
  get session(): AcApBlockEditSessionState | undefined {
    return this._session
  }

  /** True when the Block Editor is open. */
  get isActive(): boolean {
    return this._session != null
  }

  /**
   * Optional block name consumed by the next BEDIT / -BEDIT (e.g. double-click
   * on an INSERT). Cleared when read. An editable block found by
   * {@link acapGetPreselectedBlockName} takes precedence over it.
   */
  getPreferredBlockName(): string | undefined {
    const name = this._preferredBlockName
    this._preferredBlockName = undefined
    return name
  }

  /** Queues a preferred block name for the next BEDIT invocation. */
  setPreferredBlockName(name: string | undefined) {
    const trimmed = name?.trim()
    this._preferredBlockName = trimmed || undefined
  }

  /**
   * Opens the Block Editor for `blockName`, creating an empty definition when
   * the name does not yet exist.
   */
  enter(
    context: AcApContext,
    options: AcApBlockEditEnterOptions
  ): AcApBlockEditEnterResult {
    if (this._session) return { ok: false, reason: 'active' }

    const db = context.doc.database
    const can = acapCanBlockEdit(db, options.blockName)
    if (!can.ok) return can

    const name = options.blockName.trim()
    let createdNew = false
    let record = db.tables.blockTable.getAt(name)

    if (!record) {
      acapRunDatabaseEdit(db, 'BEDIT', () => {
        record = new AcDbBlockTableRecord({
          name,
          origin: new AcGePoint3d(0, 0, 0),
          blockInsertUnits:
            (db.insunits as AcDbUnitsValue) ?? AcDbUnitsValue.Undefined,
          explodability: 1,
          blockScaling: AcDbBlockScaling.Uniform,
          comments: ''
        })
        db.tables.blockTable.add(record)
      })
      createdNew = true
      record = db.tables.blockTable.getAt(name)
    }

    if (!record) return { ok: false, reason: 'missing' }

    const view = context.view as unknown as AcApBlockEditView
    const previousSpaceId = db.currentSpaceId
    const previousActiveLayoutBtrId = view.activeLayoutBtrId
    const previousBackgroundColor = view.backgroundColor

    const snapshot = [...record.newIterator()].map(e => e.clone())

    db.currentSpaceId = record.objectId
    view.ensureLayoutView(record.objectId)
    view.ensureLayoutEntitiesLoaded?.(record.objectId, { forceIfEmpty: true })
    view.activeLayoutBtrId = record.objectId
    view.backgroundColor = ACAP_BLOCK_EDITOR_BACKGROUND
    view.selectionSet.clear()
    view.zoomToFitDrawing?.(undefined, record.objectId)

    this._session = {
      database: db,
      blockName: name,
      blockBtrId: record.objectId,
      previousSpaceId,
      previousActiveLayoutBtrId,
      previousBackgroundColor,
      createdNew,
      dirty: false,
      snapshot
    }

    acapSetBlockEditSessionActive(true)
    this.patchAppendNotify(record)
    this.bindDirtyTracking(db, record.objectId)
    this.events.sessionChanged.dispatch({ session: this._session })
    return { ok: true }
  }

  /**
   * Saves the current definition (refreshes INSERTs) without leaving the
   * editor. Updates the discard snapshot.
   */
  save(context: AcApContext): AcApBlockEditSaveResult {
    const session = this._session
    if (!session) return { ok: false, reason: 'inactive' }
    if (session.database !== context.doc.database) {
      return { ok: false, reason: 'wrongDatabase' }
    }

    const db = context.doc.database
    const record = db.tables.blockTable.getAt(session.blockName)
    if (!record) {
      return { ok: false, reason: 'missing' }
    }

    session.snapshot = [...record.newIterator()].map(e => e.clone())
    session.dirty = false
    session.createdNew = false

    const inserts = acapFindLayoutInsertsDependingOnBlock(db, session.blockName)
    if (inserts.length > 0) {
      context.view.updateEntity(inserts)
    }

    this.events.sessionChanged.dispatch({ session })
    return { ok: true }
  }

  /**
   * Saves a copy of the current definition under `newName` and continues
   * editing that copy. The previous definition is restored to its last-saved
   * snapshot (or removed when it was an unsaved new block).
   */
  saveAs(context: AcApContext, newName: string): AcApBlockEditSaveResult {
    const session = this._session
    if (!session) return { ok: false, reason: 'inactive' }
    if (session.database !== context.doc.database) {
      return { ok: false, reason: 'wrongDatabase' }
    }

    const db = context.doc.database
    const trimmed = newName.trim()
    const reason = acapValidateBlockName(db, trimmed)
    if (reason) {
      return { ok: false, reason }
    }

    const source = db.tables.blockTable.getAt(session.blockName)
    if (!source) return { ok: false, reason: 'missing' }

    const previousName = session.blockName
    const previousCreatedNew = session.createdNew
    const previousSnapshot = session.snapshot
    const clones = [...source.newIterator()].map(e => e.clone())
    let newRecord: AcDbBlockTableRecord | undefined
    const view = context.view as unknown as AcApBlockEditView

    acapRunDatabaseEdit(db, 'BSAVEAS', () => {
      newRecord = new AcDbBlockTableRecord({
        name: trimmed,
        origin: source.origin.clone(),
        blockInsertUnits: source.blockInsertUnits,
        explodability: source.explodability,
        blockScaling: source.blockScaling,
        comments: source.comments ?? ''
      })
      newRecord.annotative = source.annotative
      db.tables.blockTable.add(newRecord)
      if (clones.length > 0) {
        const writable =
          db.openObjectForWrite<AcDbBlockTableRecord>(newRecord.objectId) ??
          newRecord
        writable.appendEntity(clones)
        newRecord = writable
      }

      // Leave the previous definition as last saved (or drop an unsaved new one).
      if (previousCreatedNew) {
        const existing = [...source.newIterator()]
        if (existing.length > 0) {
          new AcApEntityService(db).eraseEntities(
            existing.map(e => e.objectId)
          )
        }
        db.tables.blockTable.remove(previousName)
      } else {
        const service = new AcApEntityService(db)
        const existing = [...source.newIterator()]
        const restored = previousSnapshot.map(e => e.clone())
        if (existing.length > 0) {
          service.eraseEntities(existing.map(e => e.objectId))
        }
        if (restored.length > 0) {
          const writable =
            db.openObjectForWrite<AcDbBlockTableRecord>(source.objectId) ??
            source
          writable.appendEntity(restored)
        }
      }
    })

    if (!newRecord) return { ok: false, reason: 'missing' }

    session.blockName = trimmed
    session.blockBtrId = newRecord.objectId
    session.createdNew = false
    session.dirty = false
    session.snapshot = [...newRecord.newIterator()].map(e => e.clone())

    db.currentSpaceId = newRecord.objectId
    view.ensureLayoutView(newRecord.objectId)
    view.ensureLayoutEntitiesLoaded?.(newRecord.objectId, {
      forceIfEmpty: true
    })
    view.activeLayoutBtrId = newRecord.objectId
    view.selectionSet.clear()
    view.zoomToFitDrawing?.(undefined, newRecord.objectId)

    this.unbindDirtyTracking()
    this.patchAppendNotify(newRecord)
    this.bindDirtyTracking(db, newRecord.objectId)
    this.events.sessionChanged.dispatch({ session })
    return { ok: true }
  }

  /**
   * Saves (if requested by caller via {@link save}) is separate; this closes
   * after persisting the current definition and restores the prior layout.
   */
  closeSave(context: AcApContext): AcApBlockEditSaveResult {
    const saved = this.save(context)
    if (!saved.ok) return saved
    this.finish(context)
    return { ok: true }
  }

  /**
   * Leaves the Block Editor without rewriting the definition. Use when the
   * session is clean (`!dirty`) so entity handles are preserved.
   */
  closeClean(context: AcApContext): boolean {
    const session = this._session
    if (!session) return false
    if (session.database !== context.doc.database) {
      this.clearSessionState(context.view as unknown as AcApBlockEditView)
      return true
    }
    this.finish(context)
    return true
  }

  /**
   * Restores the enter/last-save snapshot and leaves the Block Editor.
   * Newly created unsaved definitions are removed from the block table.
   * Clean sessions (`!dirty` and not an unsaved new block) just finish.
   */
  discard(context: AcApContext): boolean {
    const session = this._session
    if (!session) return false
    if (session.database !== context.doc.database) {
      this.clearSessionState(context.view as unknown as AcApBlockEditView)
      return true
    }

    // Preserve entity object ids when nothing changed.
    if (!session.dirty && !session.createdNew) {
      return this.closeClean(context)
    }

    const db = context.doc.database
    const record = db.tables.blockTable.getAt(session.blockName)
    const view = context.view as unknown as AcApBlockEditView

    // Unsaved new definition: drop it entirely (AutoCAD BCLOSE discard).
    if (session.createdNew) {
      if (record) {
        const existing = [...record.newIterator()]
        acapRunDatabaseEdit(db, 'BCLOSE', () => {
          if (existing.length > 0) {
            new AcApEntityService(db).eraseEntities(
              existing.map(e => e.objectId)
            )
          }
          db.tables.blockTable.remove(session.blockName)
        })
        if (existing.length > 0 && view.removeEntity) {
          view.removeEntity(existing)
        }
      }
      this.finish(context)
      return true
    }

    if (record) {
      const service = new AcApEntityService(db)
      const existing = [...record.newIterator()]
      const restored = session.snapshot.map(e => e.clone())

      acapRunDatabaseEdit(db, 'BCLOSE', () => {
        if (existing.length > 0) {
          service.eraseEntities(existing.map(e => e.objectId))
        }
        if (restored.length > 0) {
          const writable =
            db.openObjectForWrite<AcDbBlockTableRecord>(record.objectId) ??
            record
          writable.appendEntity(restored)
        }
      })

      if (existing.length > 0 && view.removeEntity) {
        view.removeEntity(existing)
      }
    }

    this.finish(context)
    return true
  }

  /**
   * Aborts any active session without keeping edits. Used when the host
   * document is closed or replaced.
   */
  abort(context?: AcApContext) {
    const session = this._session
    if (!session) return

    if (context && session.database === context.doc.database) {
      try {
        this.discard(context)
      } catch {
        this.clearSessionState(context.view as unknown as AcApBlockEditView)
      }
      return
    }

    this.clearSessionState(context?.view as unknown as AcApBlockEditView)
  }

  /** Marks the session dirty (e.g. after an external edit). */
  markDirty() {
    const session = this._session
    if (!session || session.dirty) return
    session.dirty = true
    this.events.sessionChanged.dispatch({ session })
  }

  private finish(context: AcApContext) {
    const session = this._session
    if (!session) return

    const db = context.doc.database
    const view = context.view as unknown as AcApBlockEditView

    if (session.database === db) {
      db.currentSpaceId = session.previousSpaceId
      view.activeLayoutBtrId = session.previousActiveLayoutBtrId
      view.backgroundColor = session.previousBackgroundColor
      view.ensureLayoutEntitiesLoaded?.(session.previousActiveLayoutBtrId)
    }

    this.clearSessionState(view)
  }

  private clearSessionState(view: AcApBlockEditView | undefined) {
    if (view) {
      view.selectionSet.clear()
    }
    this.unbindDirtyTracking()
    this.restoreAppendNotify()
    this._session = undefined
    acapSetBlockEditSessionActive(false)
    this.events.sessionChanged.dispatch({ session: undefined })
  }

  private patchAppendNotify(record: AcDbBlockTableRecord) {
    this.restoreAppendNotify()
    const original = record.appendEntity.bind(record) as AcDbBlockTableRecord['appendEntity']
    const db = record.database
    record.appendEntity = ((entity: AcDbEntity | AcDbEntity[]) => {
      original(entity)
      // Older @mlightcad/data-model builds only notify for model/paper BTRs.
      // Re-notify for the Block Editor definition so AcApContext can addEntity.
      // Duplicate notifies are harmless (scene skips ids already present).
      if (!record.isModelSapce && !record.isPaperSapce) {
        db.notifyEntityAppended(entity)
      }
    }) as AcDbBlockTableRecord['appendEntity']
    this._appendPatch = { record, original }
  }

  private restoreAppendNotify() {
    if (!this._appendPatch) return
    this._appendPatch.record.appendEntity = this._appendPatch.original
    this._appendPatch = undefined
  }

  private bindDirtyTracking(db: AcDbDatabase, blockBtrId: AcDbObjectId) {
    this.unbindDirtyTracking()
    this._boundDb = db

    const markIfOwned = (args: {
      entity: AcDbEntity | AcDbEntity[]
      database: AcDbDatabase
    }) => {
      const session = this._session
      if (!session || args.database !== db) return
      const list = Array.isArray(args.entity) ? args.entity : [args.entity]
      for (const entity of list) {
        if (entity.ownerId === blockBtrId || entity.ownerId === session.blockBtrId) {
          this.markDirty()
          return
        }
      }
    }

    this._dirtyListener = markIfOwned
    this._eraseListener = markIfOwned
    this._modifyListener = markIfOwned
    db.events.entityAppended.addEventListener(this._dirtyListener)
    db.events.entityErased.addEventListener(this._eraseListener)
    db.events.entityModified.addEventListener(this._modifyListener)
  }

  private unbindDirtyTracking() {
    if (this._boundDb) {
      if (this._dirtyListener) {
        this._boundDb.events.entityAppended.removeEventListener(
          this._dirtyListener
        )
      }
      if (this._eraseListener) {
        this._boundDb.events.entityErased.removeEventListener(
          this._eraseListener
        )
      }
      if (this._modifyListener) {
        this._boundDb.events.entityModified.removeEventListener(
          this._modifyListener
        )
      }
    }
    this._dirtyListener = undefined
    this._eraseListener = undefined
    this._modifyListener = undefined
    this._boundDb = undefined
  }
}

/** Process-wide Block Editor session used by BEDIT / BSAVE / BCLOSE. */
export const acapBlockEditSession = new AcApBlockEditSessionManager()

/** User block names suitable for the Edit Block Definition list. */
export function acapListEditableBlockNames(db: AcDbDatabase): string[] {
  const names: string[] = []
  for (const record of db.tables.blockTable.newIterator()) {
    if (
      AcDbBlockTableRecord.isModelSapceName(record.name) ||
      AcDbBlockTableRecord.isPaperSapceName(record.name)
    ) {
      continue
    }
    if (record.isXref) continue
    if (
      (record.flags & AcDbBlockTableRecordFlag.Anonymous) !== 0 ||
      (record.flags & AcDbBlockTableRecordFlag.ExternallyDependent) !== 0
    ) {
      continue
    }
    names.push(record.name)
  }
  names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  return names
}

/**
 * Name of the block to edit according to the current pick-first selection.
 *
 * A dynamic block reference resolves to its dynamic block definition rather
 * than to the anonymous `*U` block that draws it.
 *
 * Returns `undefined` when no editable block reference is selected, or when
 * the selected references point to different blocks and the target is ambiguous.
 */
export function acapGetPreselectedBlockName(
  context: AcApContext
): string | undefined {
  const db = context.doc.database
  const blockTable = db.tables.blockTable
  const names = new Set<string>()
  for (const id of context.view.selectionSet.ids) {
    const entity = blockTable.getEntityById(id)
    if (!(entity instanceof AcDbBlockReference)) continue
    const dynamicId = new AcDbDynBlockReference(
      entity
    ).dynamicBlockTableRecord()
    const record =
      (dynamicId ? blockTable.getIdAt(dynamicId) : undefined) ??
      entity.blockTableRecord
    // Use the table's spelling so the name matches the dialog's block list.
    const name = record?.name
    if (name && acapCanBlockEdit(db, name, { allowCreate: false }).ok) {
      names.add(name)
    }
  }
  return names.size === 1 ? [...names][0] : undefined
}

/** Layout-space INSERTs of `blockName` (for double-click / ribbon helpers). */
export function acapFindBlockReferencesByName(
  db: AcDbDatabase,
  blockName: string
): AcDbBlockReference[] {
  const target = blockName.trim().toLowerCase()
  if (!target) return []
  const refs: AcDbBlockReference[] = []
  for (const record of db.tables.blockTable.newIterator()) {
    if (
      !AcDbBlockTableRecord.isModelSapceName(record.name) &&
      !AcDbBlockTableRecord.isPaperSapceName(record.name)
    ) {
      continue
    }
    for (const entity of record.newIterator()) {
      if (!(entity instanceof AcDbBlockReference)) continue
      if (entity.blockName?.toLowerCase() === target) refs.push(entity)
    }
  }
  return refs
}
