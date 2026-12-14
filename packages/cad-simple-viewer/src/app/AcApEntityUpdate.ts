import type { AcDbEntity } from '@mlightcad/data-model'

/**
 * Event payload emitted when one or more database entities are modified.
 *
 * Commit / undo / redo may deliver a single entity or a batch array (same
 * shape as `entityAppended` / `entityErased`).
 */
export interface AcDbEntityModifiedEventArgs {
  entity: AcDbEntity | AcDbEntity[]
  changes?: Partial<Record<string, unknown>>
}

/**
 * Returns true when a database entity modification only affects visibility.
 */
export function isVisibilityOnlyEntityChange(
  changes?: Partial<Record<string, unknown>>
): boolean {
  if (!changes) {
    return false
  }

  const keys = Object.keys(changes)
  return keys.length > 0 && keys.every(key => key === 'visibility')
}

/**
 * Returns true when an entity modification can be applied by toggling scene
 * visibility without rebuilding geometry.
 *
 * When `args.entity` is an array, every entity must qualify. Batch handlers
 * that mix hide-sync with geometry updates should use
 * {@link partitionEntityModifiedForSceneUpdate} instead of treating a false
 * result as “full-update the entire batch”.
 */
export function canApplyVisibilityOnlySceneUpdate(
  args: AcDbEntityModifiedEventArgs,
  hasEntity: (objectId: string) => boolean,
  getEntityVisible: (objectId: string) => boolean | undefined
): boolean {
  const { visibilityOnly, fullUpdate } = partitionEntityModifiedForSceneUpdate(
    args,
    hasEntity,
    getEntityVisible
  )
  return visibilityOnly.length > 0 && fullUpdate.length === 0
}

/**
 * Splits a modification payload into entities that can toggle scene visibility
 * in place versus those that need a full drawable rebuild.
 *
 * Commit / undo may deliver a mixed batch (e.g. progressive open left one id
 * out of the scene). Callers must not send the visibility-only subset through
 * a full scene rebuild: invisible entities are skipped by convert filtering
 * and would disappear until a later show forces a rebuild.
 */
export function partitionEntityModifiedForSceneUpdate(
  args: AcDbEntityModifiedEventArgs,
  hasEntity: (objectId: string) => boolean,
  getEntityVisible: (objectId: string) => boolean | undefined
): { visibilityOnly: AcDbEntity[]; fullUpdate: AcDbEntity[] } {
  const entities = Array.isArray(args.entity) ? args.entity : [args.entity]
  const visibilityOnly: AcDbEntity[] = []
  const fullUpdate: AcDbEntity[] = []

  for (const entity of entities) {
    if (
      canApplyVisibilityOnlySceneUpdateForOne(
        entity,
        args.changes,
        hasEntity,
        getEntityVisible
      )
    ) {
      visibilityOnly.push(entity)
    } else {
      fullUpdate.push(entity)
    }
  }

  return { visibilityOnly, fullUpdate }
}

function canApplyVisibilityOnlySceneUpdateForOne(
  entity: AcDbEntity,
  changes: Partial<Record<string, unknown>> | undefined,
  hasEntity: (objectId: string) => boolean,
  getEntityVisible: (objectId: string) => boolean | undefined
): boolean {
  const objectId = entity.objectId

  if (!hasEntity(objectId)) {
    return false
  }

  if (isVisibilityOnlyEntityChange(changes)) {
    if (changes!.visibility === true) {
      const sceneVisible = getEntityVisible(objectId)
      if (sceneVisible === undefined) {
        return false
      }
    }
    return true
  }

  // Hide-without-regen when the database already marks the entity invisible but
  // the scene slot is still drawn. Require an empty changes payload so geometry
  // or style edits always fall back to a full update.
  if (changes && Object.keys(changes).length > 0) {
    return false
  }

  const sceneVisible = getEntityVisible(objectId)
  if (sceneVisible === undefined) {
    return false
  }

  return sceneVisible && !entity.visibility
}
