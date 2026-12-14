import {
  AcCmEventManager,
  AcDbAttributeDefinition,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  type AcDbDatabase,
  type AcDbEntity,
  type AcDbObjectId,
  AcGeMatrix3d,
  AcGePoint3d
} from '@mlightcad/data-model'

import type { AcApContext } from '../../app/AcApContext.js'
import { AcApEntityService } from '../../service/AcApEntityService.js'
import { acapRunDatabaseEdit } from '../../util/AcApDatabaseEdit.js'
import {
  acapIsBlockEditSessionActive,
  acapSetRefEditSessionActive
} from './acapBlockSessionMutex.js'
import {
  acapBlockSelectionHasCircularRef,
  acapFindLayoutInsertsDependingOnBlock,
  acapValidateBlockName
} from './AcApDefineBlock.js'

/** How objects are chosen for the initial working set. */
export type AcApRefEditSelectionMethod = 'All' | 'Nested'

/** Options used when entering an in-place reference editing session. */
export interface AcApRefEditEnterOptions {
  /** Layout-space INSERT whose nesting chain was selected. */
  rootInsert: AcDbBlockReference
  /** Block definition to edit (may be a nested block name). */
  blockName: string
  /** Block MCS → WCS transform for the chosen nesting level. */
  toWcs: AcGeMatrix3d
  /** Initial working-set selection method. */
  selectionMethod: AcApRefEditSelectionMethod
  /** When true, ATTDEF entities are included in the working set. */
  displayAttributeDefinitions: boolean
}

/** Snapshot of an active reference-editing session. */
export interface AcApRefEditSessionState {
  /** Database the session was opened against. */
  database: AcDbDatabase
  /** Layout-space INSERT that was picked to start the session. */
  rootInsertId: AcDbObjectId
  /** Name of the block definition being redefined. */
  blockName: string
  /** Inverse of the enter-time MCS→WCS transform (WCS→MCS). */
  toMcs: AcGeMatrix3d
  /** Object ids currently in the working set. */
  workingSetIds: Set<AcDbObjectId>
  /**
   * Extracted clones that came from the reference. Still present in the
   * layout; erased on discard / after a successful save.
   */
  extractedIds: Set<AcDbObjectId>
  /**
   * Maps each extracted clone id to the MCS snapshot of the original
   * definition entity it came from.
   */
  extractedToSource: Map<AcDbObjectId, AcDbEntity>
  /**
   * MCS snapshots of definition entities that were nested-excluded (their
   * extracts were removed from the layout). Restored unchanged on save.
   */
  preservedSources: AcDbEntity[]
  /** Owner space that received the extracted entities. */
  ownerSpaceId: AcDbObjectId
}

/** Outcome of {@link AcApRefEditSessionManager.save}. */
export type AcApRefEditSaveResult =
  | { ok: true }
  | { ok: false; reason: 'inactive' | 'missing' | 'circular' | 'wrongDatabase' }

/** Fired when a session starts, updates, or ends. */
export interface AcApRefEditSessionEventArgs {
  /** Active session, or `undefined` when no session is open. */
  session: AcApRefEditSessionState | undefined
}

/**
 * Builds the WCS explode transform for an INSERT, matching
 * `AcDbBlockReference.getExplodeTransform` (extrusion · T · R · S · T(-base)).
 *
 * Uses the INSERT's current position/rotation/scale. Annotative presentation
 * overrides are not applied (same limitation as non-annotative explode paths
 * that call this helper directly).
 */
export function acapBlockReferenceExplodeTransform(
  insert: AcDbBlockReference
): AcGeMatrix3d {
  const base = insert.drawableBlockTableRecord?.origin ?? AcGePoint3d.ORIGIN
  const position = insert.position
  const rotation = insert.rotation
  const scaleFactors = insert.scaleFactors
  return new AcGeMatrix3d()
    .setFromExtrusionDirection(insert.normal)
    .multiply(
      new AcGeMatrix3d().makeTranslation(position.x, position.y, position.z)
    )
    .multiply(new AcGeMatrix3d().makeRotationZ(rotation))
    .multiply(
      new AcGeMatrix3d().makeScale(
        scaleFactors.x,
        scaleFactors.y,
        scaleFactors.z
      )
    )
    .multiply(new AcGeMatrix3d().makeTranslation(-base.x, -base.y, -base.z))
}

/**
 * One nesting-level candidate for the REFEDIT OK/Next prompt.
 */
export interface AcApRefEditNestingCandidate {
  /** Block definition name at this nesting level. */
  blockName: string
  /** Cumulative MCS→WCS transform for extracting this level. */
  toWcs: AcGeMatrix3d
  /** Prompt label (block name). */
  displayName: string
}

/**
 * Builds OK/Next candidates for a picked layout INSERT: the insert itself,
 * then each direct nested INSERT found in its block definition.
 */
export function acapBuildRefEditNestingCandidates(
  insert: AcDbBlockReference
): AcApRefEditNestingCandidate[] {
  const rootName = insert.blockName?.trim()
  if (!rootName) return []

  const rootToWcs = acapBlockReferenceExplodeTransform(insert)
  const candidates: AcApRefEditNestingCandidate[] = [
    {
      blockName: rootName,
      toWcs: rootToWcs.clone(),
      displayName: rootName
    }
  ]

  const record = insert.drawableBlockTableRecord
  if (!record) return candidates

  for (const entity of record.newIterator()) {
    if (!(entity instanceof AcDbBlockReference)) continue
    const nestedName = entity.blockName?.trim()
    if (!nestedName) continue
    const nestedToWcs = new AcGeMatrix3d().multiplyMatrices(
      rootToWcs,
      acapBlockReferenceExplodeTransform(entity)
    )
    candidates.push({
      blockName: nestedName,
      toWcs: nestedToWcs,
      displayName: nestedName
    })
  }

  return candidates
}

/**
 * True when `blockName` can be edited in place (local named user block).
 */
export function acapCanRefEditBlock(
  db: AcDbDatabase,
  blockName: string
): { ok: true } | { ok: false; reason: 'missing' | 'xref' | 'reserved' } {
  const trimmed = blockName.trim()
  if (!trimmed) return { ok: false, reason: 'missing' }
  const record = db.tables.blockTable.getAt(trimmed)
  if (!record) return { ok: false, reason: 'missing' }
  if (record.isXref) return { ok: false, reason: 'xref' }
  const reason = acapValidateBlockName(db, trimmed, { allowExisting: true })
  if (reason === 'xref') return { ok: false, reason: 'xref' }
  if (reason === 'reserved' || reason === 'invalid' || reason === 'empty') {
    return { ok: false, reason: 'reserved' }
  }
  return { ok: true }
}

/**
 * Manages a single in-place reference editing session (AutoCAD REFEDIT).
 *
 * Geometry from the chosen block definition is extracted into the current
 * layout space as editable clones (the working set). The original INSERT is
 * hidden for the session. {@link save} writes the working set back into the
 * block definition; {@link discard} restores the prior definition visuals.
 *
 * Save semantics mirror AutoCAD:
 * - Working-set extracts → updated definition entities
 * - Nested-excluded originals → kept unchanged in the definition
 * - REFSET-removed extracts → omitted from the definition (stay in drawing)
 * - REFSET-added / newly drawn objects → appended to the definition
 */
export class AcApRefEditSessionManager {
  private _session: AcApRefEditSessionState | undefined
  private _appendListener:
    | ((args: {
        entity: AcDbEntity | AcDbEntity[]
        database: AcDbDatabase
      }) => void)
    | undefined
  private _boundDb: AcDbDatabase | undefined

  readonly events = {
    sessionChanged: new AcCmEventManager<AcApRefEditSessionEventArgs>()
  }

  /** Active session, if any. */
  get session(): AcApRefEditSessionState | undefined {
    return this._session
  }

  /** True when a reference is being edited in place. */
  get isActive(): boolean {
    return this._session != null
  }

  /**
   * Starts a session: extracts definition geometry, hides the root INSERT,
   * and tracks the working set.
   */
  enter(context: AcApContext, options: AcApRefEditEnterOptions): boolean {
    if (this._session) return false
    // Block Editor and in-place REFEDIT are mutually exclusive.
    if (acapIsBlockEditSessionActive()) return false

    const db = context.doc.database
    const can = acapCanRefEditBlock(db, options.blockName)
    if (!can.ok) return false

    const record = db.tables.blockTable.getAt(options.blockName.trim())
    if (!record) return false

    const owner = resolveOwnerSpace(db, options.rootInsert)
    if (!owner) return false

    const toWcs = options.toWcs.clone()
    const toMcs = toWcs.clone().invert()
    const extracted: AcDbEntity[] = []
    const sourceSnapshots: AcDbEntity[] = []

    for (const entity of record.newIterator()) {
      if (
        !options.displayAttributeDefinitions &&
        entity instanceof AcDbAttributeDefinition
      ) {
        continue
      }
      sourceSnapshots.push(entity.clone())
      extracted.push(entity.clone().transformBy(toWcs))
    }

    if (extracted.length === 0) return false

    const extractedIds = new Set<AcDbObjectId>()
    const workingSetIds = new Set<AcDbObjectId>()
    const extractedToSource = new Map<AcDbObjectId, AcDbEntity>()

    acapRunDatabaseEdit(db, 'REFEDIT', () => {
      owner.appendEntity(extracted)
    })

    for (let i = 0; i < extracted.length; i++) {
      const entity = extracted[i]
      extractedIds.add(entity.objectId)
      workingSetIds.add(entity.objectId)
      extractedToSource.set(entity.objectId, sourceSnapshots[i])
    }

    context.view.setEntitySceneVisible(options.rootInsert.objectId, false)
    context.view.selectionSet.clear()

    this._session = {
      database: db,
      rootInsertId: options.rootInsert.objectId,
      blockName: options.blockName.trim(),
      toMcs,
      workingSetIds,
      extractedIds,
      extractedToSource,
      preservedSources: [],
      ownerSpaceId: owner.objectId
    }

    acapSetRefEditSessionActive(true)
    this.bindAutoAdd(db)
    this.events.sessionChanged.dispatch({ session: this._session })
    return true
  }

  /**
   * After enter with Nested selection: keep only `ids` in the working set.
   * Non-selected extracts are erased from the layout and their original MCS
   * snapshots are preserved so save can restore them unchanged in the
   * definition (AutoCAD Nested semantics).
   */
  applyNestedSelection(context: AcApContext, ids: readonly AcDbObjectId[]) {
    const session = this._session
    if (!session) return
    if (session.database !== context.doc.database) return

    const keep = new Set(ids.filter(id => session.extractedIds.has(id)))
    if (keep.size === 0) return

    const remove: AcDbObjectId[] = []
    for (const id of session.extractedIds) {
      if (!keep.has(id)) remove.push(id)
    }

    for (const id of remove) {
      const source = session.extractedToSource.get(id)
      if (source) {
        session.preservedSources.push(source)
        session.extractedToSource.delete(id)
      }
      session.extractedIds.delete(id)
      session.workingSetIds.delete(id)
    }

    if (remove.length > 0) {
      acapRunDatabaseEdit(context.doc.database, 'REFEDIT', () => {
        new AcApEntityService(context.doc.database).eraseEntities(remove)
      })
    }

    session.workingSetIds = keep
    this.events.sessionChanged.dispatch({ session })
  }

  /** Adds layout entities to the working set (REFSET Add). */
  addToWorkingSet(ids: readonly AcDbObjectId[]): number {
    const session = this._session
    if (!session) return 0
    let added = 0
    for (const id of ids) {
      if (id === session.rootInsertId) continue
      if (session.workingSetIds.has(id)) continue
      session.workingSetIds.add(id)
      added++
    }
    if (added > 0) {
      this.events.sessionChanged.dispatch({ session })
    }
    return added
  }

  /** Removes entities from the working set (REFSET Remove). */
  removeFromWorkingSet(ids: readonly AcDbObjectId[]): number {
    const session = this._session
    if (!session) return 0
    let removed = 0
    for (const id of ids) {
      if (!session.workingSetIds.has(id)) continue
      session.workingSetIds.delete(id)
      removed++
    }
    if (removed > 0) {
      this.events.sessionChanged.dispatch({ session })
    }
    return removed
  }

  /**
   * Saves the working set back into the block definition and ends the session.
   */
  save(context: AcApContext): AcApRefEditSaveResult {
    const session = this._session
    if (!session) return { ok: false, reason: 'inactive' }
    if (session.database !== context.doc.database) {
      return { ok: false, reason: 'wrongDatabase' }
    }

    const db = context.doc.database
    const record = db.tables.blockTable.getAt(session.blockName)
    if (!record) {
      this.discard(context)
      return { ok: false, reason: 'missing' }
    }

    const service = new AcApEntityService(db)
    const workingEntities = service
      .getEntitiesByIds([...session.workingSetIds])
      .filter(e => e.objectId !== session.rootInsertId)

    if (acapBlockSelectionHasCircularRef(workingEntities, session.blockName)) {
      return { ok: false, reason: 'circular' }
    }

    const toMcs = session.toMcs
    // 1) Nested-excluded originals stay in the definition unchanged.
    const newDef: AcDbEntity[] = session.preservedSources.map(e => e.clone())
    // 2) Working-set entities (edited extracts + REFSET-added / newly drawn).
    for (const entity of workingEntities) {
      newDef.push(entity.clone().transformBy(toMcs))
    }
    // Extracted clones that were REFSET-removed are intentionally omitted
    // from the definition and left in the drawing.

    const layoutIdsToErase = new Set<AcDbObjectId>([
      ...session.extractedIds,
      ...session.workingSetIds
    ])
    layoutIdsToErase.delete(session.rootInsertId)

    acapRunDatabaseEdit(db, 'REFCLOSE', () => {
      const existingIds = [...record.newIterator()].map(e => e.objectId)
      if (existingIds.length > 0) {
        service.eraseEntities(existingIds)
      }
      const writable =
        db.openObjectForWrite<AcDbBlockTableRecord>(record.objectId) ?? record
      // Preserve the existing block origin; extract/save transforms already
      // account for it via toWcs / toMcs.
      if (newDef.length > 0) {
        writable.appendEntity(newDef)
      }
      if (layoutIdsToErase.size > 0) {
        service.eraseEntities([...layoutIdsToErase])
      }
    })

    const inserts = acapFindLayoutInsertsDependingOnBlock(db, session.blockName)
    if (inserts.length > 0) {
      context.view.updateEntity(inserts)
    }

    this.finish(context, session)
    return { ok: true }
  }

  /** Discards working-set changes and ends the session. */
  discard(context: AcApContext): boolean {
    const session = this._session
    if (!session) return false
    if (session.database !== context.doc.database) {
      // Still clear the process-wide session so a stale doc cannot block
      // future REFEDIT, but skip DB edits against the wrong drawing.
      this.clearSessionState(context.view, session)
      return true
    }

    const extracted = [...session.extractedIds]
    if (extracted.length > 0) {
      acapRunDatabaseEdit(context.doc.database, 'REFCLOSE', () => {
        new AcApEntityService(context.doc.database).eraseEntities(extracted)
      })
    }

    this.finish(context, session)
    return true
  }

  /**
   * Aborts any active session without writing back. Used when the host
   * document is closed or replaced so the process-wide singleton cannot
   * leak across drawings.
   */
  abort(context?: AcApContext) {
    const session = this._session
    if (!session) return

    if (context && session.database === context.doc.database) {
      const extracted = [...session.extractedIds]
      if (extracted.length > 0) {
        try {
          acapRunDatabaseEdit(context.doc.database, 'REFCLOSE', () => {
            new AcApEntityService(context.doc.database).eraseEntities(
              extracted
            )
          })
        } catch {
          // Best-effort cleanup while the document is going away.
        }
      }
      this.finish(context, session)
      return
    }

    this.clearSessionState(context?.view, session)
  }

  private finish(context: AcApContext, session: AcApRefEditSessionState) {
    context.view.setEntitySceneVisible(session.rootInsertId, true)
    const root = context.doc.database.tables.blockTable.getEntityById(
      session.rootInsertId
    )
    if (root) {
      context.view.updateEntity([root])
    }
    this.clearSessionState(context.view, session)
  }

  private clearSessionState(
    view:
      | {
          setEntitySceneVisible(id: AcDbObjectId, visible: boolean): boolean
          selectionSet: { clear(): void }
        }
      | undefined,
    session: AcApRefEditSessionState
  ) {
    if (view) {
      view.setEntitySceneVisible(session.rootInsertId, true)
      view.selectionSet.clear()
    }
    this.unbindAutoAdd()
    this._session = undefined
    acapSetRefEditSessionActive(false)
    this.events.sessionChanged.dispatch({ session: undefined })
  }

  private bindAutoAdd(db: AcDbDatabase) {
    this.unbindAutoAdd()
    this._boundDb = db
    this._appendListener = args => {
      const session = this._session
      if (!session || args.database !== db) return
      const list = Array.isArray(args.entity) ? args.entity : [args.entity]
      let changed = false
      for (const entity of list) {
        if (entity.ownerId !== session.ownerSpaceId) continue
        if (entity.objectId === session.rootInsertId) continue
        if (session.extractedIds.has(entity.objectId)) continue
        if (session.workingSetIds.has(entity.objectId)) continue
        session.workingSetIds.add(entity.objectId)
        changed = true
      }
      if (changed) {
        this.events.sessionChanged.dispatch({ session })
      }
    }
    db.events.entityAppended.addEventListener(this._appendListener)
  }

  private unbindAutoAdd() {
    if (this._boundDb && this._appendListener) {
      this._boundDb.events.entityAppended.removeEventListener(
        this._appendListener
      )
    }
    this._appendListener = undefined
    this._boundDb = undefined
  }
}

function resolveOwnerSpace(
  db: AcDbDatabase,
  entity: AcDbEntity
): AcDbBlockTableRecord | undefined {
  const ownerId = entity.ownerId
  if (!ownerId) return undefined
  const owner = db.getObjectById(ownerId)
  return owner instanceof AcDbBlockTableRecord ? owner : undefined
}

/** Process-wide REFEDIT session manager used by REFEDIT / REFSET / REFCLOSE. */
export const acapRefEditSession = new AcApRefEditSessionManager()
