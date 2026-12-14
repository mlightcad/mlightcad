import {
  AcDbBlockReference,
  AcDbBlockScaling,
  AcDbBlockTableRecord,
  AcDbBlockTableRecordFlag,
  type AcDbDatabase,
  type AcDbEntity,
  AcDbUnitsValue,
  AcGeMatrix3d,
  AcGePoint3d,
  type AcGePoint3dLike
} from '@mlightcad/data-model'

import { AcApEntityService } from '../../service/AcApEntityService.js'

/** How selected geometry is handled after the block definition is written. */
export type AcApBlockRetention = 'retain' | 'convert' | 'delete'

/** Reason a block name cannot be used for {@link acapDefineBlock}. */
export type AcApBlockNameError =
  | 'empty'
  | 'invalid'
  | 'exists'
  | 'reserved'
  | 'xref'

/** Options for {@link acapDefineBlock}. */
export interface AcApDefineBlockOptions {
  /** Block name (trimmed). */
  name: string
  /** Geometry to include; cloned into the definition. */
  entities: AcDbEntity[]
  /** WCS insertion base point. */
  basePoint: AcGePoint3dLike
  /** What to do with the source entities after defining the block. */
  retention: AcApBlockRetention
  /**
   * When `true` and the name already exists, replace that definition's
   * contents. When `false`, an existing name is an error.
   */
  redefine?: boolean
  /** Annotative block definition. Default `false`. */
  annotative?: boolean
  /** Uniform vs any scale on insert. Default {@link AcDbBlockScaling.Uniform}. */
  blockScaling?: AcDbBlockScaling
  /** `1` = allow explode, `0` = disallow. Default `1`. */
  explodability?: number
  /** Insertion units. Default: drawing `insunits`, or Unitless when unset. */
  blockInsertUnits?: AcDbUnitsValue
  /** Block description (DXF group 4). Default empty. */
  comments?: string
}

/** Outcome of {@link acapDefineBlock}. */
export interface AcApDefineBlockResult {
  /** The created or redefined block table record. */
  record: AcDbBlockTableRecord
  /** Insert created when retention is `convert`; otherwise `undefined`. */
  reference?: AcDbBlockReference
  /** Number of source entities erased (`convert` / `delete`). */
  erasedCount: number
  /** True when an existing definition's contents were replaced. */
  redefined: boolean
}

/**
 * Validates a block name for create or redefine.
 *
 * @param db - Drawing database.
 * @param name - Candidate name.
 * @param options.allowExisting - When true, an existing user block is OK
 *   (redefine path). Default false.
 * @returns `undefined` when valid, otherwise a reason code.
 */
export function acapValidateBlockName(
  db: AcDbDatabase,
  name: string,
  options?: { allowExisting?: boolean }
): AcApBlockNameError | undefined {
  const trimmed = name.trim()
  if (!trimmed) return 'empty'
  if (
    trimmed.startsWith('*') ||
    /[<>/\\":;?*|,=`\r\n]/.test(trimmed)
  ) {
    return 'invalid'
  }
  if (
    AcDbBlockTableRecord.isModelSapceName(trimmed) ||
    AcDbBlockTableRecord.isPaperSapceName(trimmed)
  ) {
    return 'reserved'
  }
  const existing = db.tables.blockTable.getAt(trimmed)
  if (!existing) return undefined
  if (existing.isXref) return 'xref'
  if (
    (existing.flags & AcDbBlockTableRecordFlag.Anonymous) !== 0 ||
    (existing.flags & AcDbBlockTableRecordFlag.ExternallyDependent) !== 0
  ) {
    return 'reserved'
  }
  if (!options?.allowExisting) return 'exists'
  return undefined
}

/**
 * True when `entities` contain an INSERT of `blockName` (direct circular
 * reference). Nested self-refs through other blocks are not walked.
 */
export function acapBlockSelectionHasCircularRef(
  entities: readonly AcDbEntity[],
  blockName: string
): boolean {
  const target = blockName.trim().toLowerCase()
  for (const entity of entities) {
    if (!(entity instanceof AcDbBlockReference)) continue
    if (entity.blockName?.toLowerCase() === target) return true
  }
  return false
}

/**
 * True when placing an INSERT of `nestedBlockName` into
 * `containerBlockName` would create a circular block reference (direct or
 * through nested definitions).
 */
export function acapWouldCreateCircularBlockRef(
  db: AcDbDatabase,
  containerBlockName: string,
  nestedBlockName: string
): boolean {
  const nested = nestedBlockName.trim().toLowerCase()
  if (!nested) return false
  // Blocks that depend on the container (including itself). Inserting any of
  // those into the container recreates a cycle.
  return collectBlocksDependingOn(db, containerBlockName).has(nested)
}

/**
 * Creates or redefines a block definition from copies of `entities`, moved so
 * that `basePoint` becomes the block origin, then applies retention.
 *
 * Call inside a Write-mode command or {@link acapRunDatabaseEdit} so the
 * whole operation is one undo step.
 */
export function acapDefineBlock(
  db: AcDbDatabase,
  options: AcApDefineBlockOptions
): AcApDefineBlockResult {
  const name = options.name.trim()
  const redefine = options.redefine === true
  const reason = acapValidateBlockName(db, name, { allowExisting: redefine })
  if (reason) {
    throw new Error(`Invalid block name '${name}': ${reason}`)
  }
  if (options.entities.length === 0) {
    throw new Error('No objects selected for block definition')
  }
  if (acapBlockSelectionHasCircularRef(options.entities, name)) {
    throw new Error(`Circular reference: block '${name}' cannot contain itself`)
  }

  const base = new AcGePoint3d(options.basePoint)
  const toOrigin = new AcGeMatrix3d().makeTranslation(-base.x, -base.y, -base.z)
  const clones = options.entities.map(e => e.clone().transformBy(toOrigin))

  const blockTable = db.tables.blockTable
  let record = blockTable.getAt(name)
  let redefined = false
  if (record) {
    if (!redefine) {
      throw new Error(`Invalid block name '${name}': exists`)
    }
    redefined = true
    const existingIds = [...record.newIterator()].map(e => e.objectId)
    if (existingIds.length > 0) {
      new AcApEntityService(db).eraseEntities(existingIds)
    }
  } else {
    record = new AcDbBlockTableRecord({
      name,
      origin: new AcGePoint3d(0, 0, 0),
      blockInsertUnits:
        options.blockInsertUnits ??
        (db.insunits as AcDbUnitsValue) ??
        AcDbUnitsValue.Undefined,
      explodability:
        options.explodability === undefined ? 1 : options.explodability,
      blockScaling: options.blockScaling ?? AcDbBlockScaling.Uniform,
      comments: options.comments ?? ''
    })
    blockTable.add(record)
  }

  const writable =
    db.openObjectForWrite<AcDbBlockTableRecord>(record.objectId) ?? record
  writable.origin = new AcGePoint3d(0, 0, 0)
  applyBlockAttrs(writable, db, options, !redefined)
  writable.appendEntity(clones)
  record = writable

  let reference: AcDbBlockReference | undefined
  let erasedCount = 0
  const sourceIds = options.entities.map(e => e.objectId)

  if (options.retention === 'convert') {
    const owner =
      resolveOwnerSpace(db, options.entities[0]) ?? blockTable.modelSpace
    reference = new AcDbBlockReference(name)
    reference.position = new AcGePoint3d(base)
    const layer = options.entities[0]?.layer
    if (layer) reference.layer = layer
    owner.appendEntity(reference)
    erasedCount = new AcApEntityService(db).eraseEntities(sourceIds)
  } else if (options.retention === 'delete') {
    erasedCount = new AcApEntityService(db).eraseEntities(sourceIds)
  }

  return { record, reference, erasedCount, redefined }
}

/**
 * Layout-space INSERTs whose drawable must be rebuilt after `blockName` is
 * redefined — direct inserts of that block, plus inserts of any block that
 * nests it (geometry was baked at convert time).
 */
export function acapFindLayoutInsertsDependingOnBlock(
  db: AcDbDatabase,
  blockName: string
): AcDbBlockReference[] {
  const affected = collectBlocksDependingOn(db, blockName)
  if (affected.size === 0) return []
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
      const name = entity.blockName?.toLowerCase()
      if (name && affected.has(name)) refs.push(entity)
    }
  }
  return refs
}

function collectBlocksDependingOn(
  db: AcDbDatabase,
  blockName: string
): Set<string> {
  const target = blockName.trim().toLowerCase()
  if (!target) return new Set()

  const dependsOn = new Map<string, string[]>()
  for (const record of db.tables.blockTable.newIterator()) {
    const refs: string[] = []
    for (const entity of record.newIterator()) {
      if (!(entity instanceof AcDbBlockReference)) continue
      const name = entity.blockName?.toLowerCase()
      if (name) refs.push(name)
    }
    dependsOn.set(record.name.toLowerCase(), refs)
  }

  const affected = new Set<string>([target])
  let changed = true
  while (changed) {
    changed = false
    for (const [name, refs] of dependsOn) {
      if (affected.has(name)) continue
      if (refs.some(ref => affected.has(ref))) {
        affected.add(name)
        changed = true
      }
    }
  }
  return affected
}

/**
 * Applies definition attributes. On redefine (`isNew === false`), omitted
 * options leave the existing BTR values unchanged.
 */
function applyBlockAttrs(
  record: AcDbBlockTableRecord,
  db: AcDbDatabase,
  options: AcApDefineBlockOptions,
  isNew: boolean
) {
  if (options.annotative !== undefined) {
    record.annotative = options.annotative
  } else if (isNew) {
    record.annotative = false
  }

  if (options.blockScaling !== undefined) {
    record.blockScaling = options.blockScaling
  } else if (isNew) {
    record.blockScaling = AcDbBlockScaling.Uniform
  }

  if (options.explodability !== undefined) {
    record.explodability = options.explodability
  } else if (isNew) {
    record.explodability = 1
  }

  if (options.blockInsertUnits !== undefined) {
    record.blockInsertUnits = options.blockInsertUnits
  } else if (isNew) {
    record.blockInsertUnits =
      (db.insunits as AcDbUnitsValue) ?? AcDbUnitsValue.Undefined
  }

  if (options.comments !== undefined) {
    record.comments = options.comments
  } else if (isNew) {
    record.comments = ''
  }
}

function resolveOwnerSpace(db: AcDbDatabase, entity: AcDbEntity | undefined) {
  if (!entity) return undefined
  const ownerId = entity.ownerId
  if (!ownerId) return undefined
  const owner = db.getObjectById(ownerId)
  return owner instanceof AcDbBlockTableRecord ? owner : undefined
}
