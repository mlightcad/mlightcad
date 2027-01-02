import {
  AcDb2dPolyline,
  AcDbArc,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbCircle,
  AcDbDimension,
  AcDbEllipse,
  AcDbEntity,
  AcDbMInsertBlock,
  AcDbObjectId,
  AcDbOsnapMode,
  AcDbPolyline,
  AcDbTable,
  AcGeBox3d,
  AcGeCircArc2d,
  AcGeMatrix3d,
  AcGePoint2dLike,
  AcGePoint3d,
  AcGePoint3dLike
} from '@mlightcad/data-model'

/** Geometric center acquired by hovering circular geometry. */
export interface AcEdOsnapCenterMark {
  x: number
  y: number
  z: number
}

const BULGE_EPS = 1e-10

/**
 * Max AutoCAD-style acquired center ticks kept during one point prompt.
 *
 * Hovering many circles/arcs appends a tick per unique center. Without a
 * cap, a fast sweep recreates hundreds of DOM markers on every pointer
 * move and the canvas appears frozen.
 */
export const ACED_MAX_ACQUIRED_CENTER_MARKS = 32

function hypot2(ax: number, ay: number, bx: number, by: number) {
  return Math.hypot(ax - bx, ay - by)
}

function distToSegment(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
) {
  const dx = x1 - x0
  const dy = y1 - y0
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-18) return hypot2(px, py, x0, y0)
  let t = ((px - x0) * dx + (py - y0) * dy) / lenSq
  t = Math.max(0, Math.min(1, t))
  return hypot2(px, py, x0 + t * dx, y0 + t * dy)
}

function tryBulgeArc(
  start: AcGePoint2dLike,
  end: AcGePoint2dLike,
  bulge: number
): AcGeCircArc2d | undefined {
  if (!(Math.abs(bulge) > BULGE_EPS)) return undefined
  try {
    const arc = new AcGeCircArc2d(start, end, bulge)
    if (!(arc.radius > 0) || !Number.isFinite(arc.radius)) return undefined
    return arc
  } catch {
    return undefined
  }
}

function markFromPoint(point: AcGePoint3dLike): AcEdOsnapCenterMark {
  return {
    x: point.x,
    y: point.y,
    z: point.z ?? 0
  }
}

function transformMark(
  mark: AcEdOsnapCenterMark,
  matrix: AcGeMatrix3d
): AcEdOsnapCenterMark {
  const point = new AcGePoint3d(mark.x, mark.y, mark.z).applyMatrix4(matrix)
  return markFromPoint(point)
}

/**
 * Child spatial-index ids may get a `#n` suffix when the same object appears
 * more than once in a block (see {@link uniquifySpatialItemIds}). Strip that
 * before matching database object ids.
 */
export function canonicalGsMark(id: AcDbObjectId): AcDbObjectId {
  if (typeof id !== 'string') return id
  return id.replace(/#\d+$/, '')
}

/**
 * 0-based occurrence index encoded in a spatial-index child id (`id` → 0,
 * `id#1` → 1, …). Matches depth-first leaf order used when flattening nested
 * INSERT child boxes.
 */
export function gsMarkOccurrence(id: AcDbObjectId): number {
  if (typeof id !== 'string') return 0
  const match = /#(\d+)$/.exec(id)
  return match ? Number(match[1]) : 0
}

function polylineVertices(entity: AcDbPolyline | AcDb2dPolyline): Array<{
  x: number
  y: number
  bulge: number
}> {
  if (entity instanceof AcDb2dPolyline) {
    const count = entity.numberOfVertices
    return Array.from({ length: count }, (_, i) => {
      const p = entity.getPointAt(i)
      return { x: p.x, y: p.y, bulge: entity.getBulgeAt(i) }
    })
  }

  const runtimeVertices = (
    entity as unknown as {
      _geo?: { vertices?: Array<{ x: number; y: number; bulge?: number }> }
    }
  )._geo?.vertices
  if (runtimeVertices && runtimeVertices.length > 0) {
    return runtimeVertices.map(vertex => ({
      x: vertex.x,
      y: vertex.y,
      bulge: vertex.bulge ?? 0
    }))
  }

  const count = entity.numberOfVertices
  return Array.from({ length: count }, (_, i) => {
    const p = entity.getPoint2dAt(i)
    return { x: p.x, y: p.y, bulge: 0 }
  })
}

function collectPolylineArcCenter(
  entity: AcDbPolyline | AcDb2dPolyline,
  pickPoint: AcGePoint3dLike
): AcEdOsnapCenterMark | undefined {
  const vertices = polylineVertices(entity)
  if (vertices.length < 2) return undefined

  const segmentCount = entity.closed ? vertices.length : vertices.length - 1
  let bestDist = Number.POSITIVE_INFINITY
  let bestArc: AcGeCircArc2d | undefined

  for (let i = 0; i < segmentCount; i++) {
    const start = vertices[i]!
    const end = vertices[(i + 1) % vertices.length]!
    const arc = tryBulgeArc(start, end, start.bulge)
    let dist: number
    if (arc) {
      const nearest = arc.nearestPoint(pickPoint)
      dist = hypot2(pickPoint.x, pickPoint.y, nearest.x, nearest.y)
    } else {
      dist = distToSegment(
        pickPoint.x,
        pickPoint.y,
        start.x,
        start.y,
        end.x,
        end.y
      )
    }
    if (dist < bestDist) {
      bestDist = dist
      bestArc = arc
    }
  }

  if (!bestArc) return undefined
  return markFromPoint({
    x: bestArc.center.x,
    y: bestArc.center.y,
    z: entity.elevation
  })
}

function collectFromOsnapCenter(
  entity: AcDbEntity,
  pickPoint: AcGePoint3dLike,
  gsMark?: AcDbObjectId
): AcEdOsnapCenterMark[] {
  const points: AcGePoint3dLike[] = []
  entity.subGetOsnapPoints(
    AcDbOsnapMode.Center,
    pickPoint,
    pickPoint,
    points,
    gsMark
  )
  return points.map(point => markFromPoint(point))
}

/**
 * Full INSERT transform (OCS blockTransform + extrusion), matching the WCS
 * frame of `subGetIntersectCurves`. Maps block-definition coordinates of the
 * reference's direct children into its owner space.
 */
export function acedBlockReferenceInsertionMatrix(
  blockRef: AcDbBlockReference
): AcGeMatrix3d {
  return new AcGeMatrix3d()
    .setFromExtrusionDirection(blockRef.normal)
    .multiply(blockRef.blockTransform)
}

/**
 * Center of a spatial-index child box, used as the `hintPoint` of
 * {@link resolveBlockSubEntity} to prefer the INSERT instance under the cursor.
 */
export function blockChildBoxHint(child: {
  minX?: number
  minY?: number
  maxX?: number
  maxY?: number
}): AcGePoint3dLike | undefined {
  if (
    child.minX == null ||
    child.minY == null ||
    child.maxX == null ||
    child.maxY == null
  ) {
    return undefined
  }
  return {
    x: (child.minX + child.maxX) / 2,
    y: (child.minY + child.maxY) / 2,
    z: 0
  }
}

/**
 * Resolves a block-reference sub-entity identified by a spatial-index gsMark.
 *
 * Returns the leaf entity and the cumulative transform that maps its local
 * geometry into the caller space (typically WCS).
 *
 * When `gsMark` carries a `#n` suffix, the n-th depth-first match of the
 * canonical object id is returned so duplicate nested INSERT instances are
 * disambiguated (#745). When no suffix is present and `hintPoint` is given,
 * nested INSERTs whose extents do not contain the hint are skipped so the
 * instance under the cursor is preferred over the first DFS match.
 *
 * INSERT spatial boxes flatten nested groups, so a DIMENSION contributes the
 * anonymous `*D` leaf ids rather than the dimension handle. Those leaves map
 * back to the owning DIMENSION: snap and intersection must use the dimension
 * entity so the dim-block transform is applied.
 */
export function resolveBlockSubEntity(
  blockRef: AcDbBlockReference,
  gsMark: AcDbObjectId,
  parentMat: AcGeMatrix3d = new AcGeMatrix3d(),
  hintPoint?: AcGePoint3dLike
): { entity: AcDbEntity; transform: AcGeMatrix3d } | undefined {
  const occurrence = gsMarkOccurrence(gsMark)
  const result = resolveBlockSubEntityOccurrence(
    blockRef,
    canonicalGsMark(gsMark),
    occurrence,
    parentMat,
    hintPoint,
    /* allowHintPrune */ occurrence === 0 && hintPoint != null,
    { activeBlocks: new Set(), cycles: new Map() }
  )
  return result.found
}

/** XY containment with padding — spatial child boxes have no Z (#745). */
function extentsContainXY(
  extents: { min: AcGePoint3dLike; max: AcGePoint3dLike },
  point: AcGePoint3dLike,
  pad = 1e-4
): boolean {
  return (
    point.x >= extents.min.x - pad &&
    point.x <= extents.max.x + pad &&
    point.y >= extents.min.y - pad &&
    point.y <= extents.max.y + pad
  )
}

interface ResolveContext {
  activeBlocks: Set<AcDbBlockTableRecord>
  cycles: Map<AcDbBlockTableRecord, boolean>
}

/** The block definition whose contents determine an INSERT's extents. */
function extentsRecord(
  ref: AcDbBlockReference
): AcDbBlockTableRecord | undefined {
  if (ref instanceof AcDbTable) {
    try {
      return ref.blockTableRecord
    } catch {
      return undefined
    }
  }
  return ref.drawableBlockTableRecord
}

function hasBlockCycle(
  record: AcDbBlockTableRecord,
  cycles: Map<AcDbBlockTableRecord, boolean>,
  active = new Set<AcDbBlockTableRecord>()
): boolean {
  if (active.has(record)) return true
  const known = cycles.get(record)
  if (known !== undefined) return known

  active.add(record)
  let cyclic = false
  for (const entity of record.newIterator()) {
    if (!(entity instanceof AcDbBlockReference)) continue
    const child = extentsRecord(entity)
    if (child && hasBlockCycle(child, cycles, active)) {
      cyclic = true
      break
    }
  }
  active.delete(record)
  cycles.set(record, cyclic)
  return cyclic
}

/**
 * Extents for hint pruning. The data model may recurse indefinitely when a
 * damaged block contains itself, so cyclic content is bounded by skipping the
 * circular references. Undefined means that pruning cannot be applied safely.
 */
function hintExtents(
  ref: AcDbBlockReference,
  context: ResolveContext,
  active = new Set<AcDbBlockTableRecord>()
): AcGeBox3d | undefined {
  const record = extentsRecord(ref)
  if (!record || !hasBlockCycle(record, context.cycles)) {
    return ref.geometricExtents
  }
  if (ref instanceof AcDbMInsertBlock && ref.rows * ref.columns > 1) {
    return undefined
  }

  active.add(record)
  try {
    const local = new AcGeBox3d()
    for (const entity of record.newIterator()) {
      let extents: AcGeBox3d | undefined
      if (entity instanceof AcDbBlockReference) {
        const child = extentsRecord(entity)
        if (child && active.has(child)) continue
        extents = hintExtents(entity, context, active)
      } else {
        extents = entity.geometricExtents
      }
      if (!extents) return undefined
      local.union(extents)
    }
    const matrix =
      ref instanceof AcDbTable
        ? ref.blockTransform
        : acedBlockReferenceInsertionMatrix(ref)
    return local.applyMatrix4(matrix)
  } finally {
    active.delete(record)
  }
}

/**
 * Anonymous blocks whose drawn leaves are indexed under the owning entity.
 * DIMENSION `*D` blocks are the case that INSERT child picks actually hit.
 */
function anonymousRecordsOwnedBy(entity: AcDbEntity): AcDbBlockTableRecord[] {
  if (!(entity instanceof AcDbDimension) || !entity.database) return []
  const presentation = entity.resolveAnnotativePresentation()
  const ids = new Set<string>()
  if (presentation.dimBlockId) ids.add(presentation.dimBlockId)
  if (entity.dimBlockId) ids.add(entity.dimBlockId)
  const records: AcDbBlockTableRecord[] = []
  for (const id of ids) {
    const record =
      entity.database.tables.blockTable.getAt(id) ??
      entity.database.tables.blockTable.getIdAt(id)
    if (record) records.push(record)
  }
  return records
}

/**
 * True when `targetId` is a drawable leaf of `record`, including nested
 * INSERT content such as dimension arrow blocks.
 */
function blockRecordContainsObjectId(
  record: AcDbBlockTableRecord,
  targetId: AcDbObjectId,
  active: Set<AcDbBlockTableRecord>
): boolean {
  if (active.has(record)) return false
  active.add(record)
  try {
    for (const entity of record.newIterator()) {
      if (entity.objectId === targetId) return true
      if (entity instanceof AcDbBlockReference) {
        const child = entity.blockTableRecord
        if (child && blockRecordContainsObjectId(child, targetId, active)) {
          return true
        }
      }
      if (entityOwnsAnonymousGsMark(entity, targetId, active)) return true
    }
    return false
  } finally {
    active.delete(record)
  }
}

/**
 * True when `targetId` belongs to an anonymous block owned by `entity`
 * (for example a DIMENSION `*D` line or arrow).
 */
function entityOwnsAnonymousGsMark(
  entity: AcDbEntity,
  targetId: AcDbObjectId,
  active: Set<AcDbBlockTableRecord> = new Set()
): boolean {
  const records = anonymousRecordsOwnedBy(entity)
  for (const record of records) {
    if (blockRecordContainsObjectId(record, targetId, active)) return true
  }
  if (records.length === 0 || !entity.database) return false

  // Leaf lives in the anonymous block, whose owner is the block table rather
  // than the DIMENSION. Match the leaf's owner record to this entity.
  const leaf = entity.database.getObjectById(targetId)
  if (!leaf) return false
  const owner = entity.database.getObjectById(leaf.ownerId)
  return (
    owner instanceof AcDbBlockTableRecord &&
    records.some(record => record.objectId === owner.objectId)
  )
}

function resolveBlockSubEntityOccurrence(
  blockRef: AcDbBlockReference,
  targetId: AcDbObjectId,
  remaining: number,
  parentMat: AcGeMatrix3d,
  hintPoint: AcGePoint3dLike | undefined,
  allowHintPrune: boolean,
  context: ResolveContext
):
  | {
      found: { entity: AcDbEntity; transform: AcGeMatrix3d }
      remaining: number
    }
  | { found: undefined; remaining: number } {
  const { activeBlocks } = context
  const blockTableRecord = blockRef.blockTableRecord
  // A damaged drawing may hold a block that inserts itself. It is not drawn
  // inside its own content, so it must not be searched or counted there.
  if (!blockTableRecord || activeBlocks.has(blockTableRecord)) {
    return { found: undefined, remaining }
  }
  activeBlocks.add(blockTableRecord)

  const thisMat = new AcGeMatrix3d().multiplyMatrices(
    parentMat,
    acedBlockReferenceInsertionMatrix(blockRef)
  )

  let localHint: AcGePoint3d | undefined
  if (allowHintPrune && hintPoint != null && remaining === 0) {
    localHint = new AcGePoint3d(hintPoint).applyMatrix4(
      thisMat.clone().invert()
    )
  }

  for (const entity of blockTableRecord.newIterator()) {
    if (entity instanceof AcDbBlockReference) {
      const childRecord = entity.blockTableRecord
      if (childRecord && activeBlocks.has(childRecord)) continue
    }
    if (entity.objectId === targetId) {
      if (remaining > 0) {
        remaining -= 1
        continue
      }
      return { found: { entity, transform: thisMat }, remaining: 0 }
    }
    // Flattened INSERT picks report anonymous-block leaf ids (DIMENSION *D
    // lines, arrow inserts). Count each owning composite as one occurrence
    // so duplicate nested instances still honour the `#n` suffix.
    if (
      !(entity instanceof AcDbBlockReference) &&
      entityOwnsAnonymousGsMark(entity, targetId)
    ) {
      if (remaining > 0) {
        remaining -= 1
        continue
      }
      return { found: { entity, transform: thisMat }, remaining: 0 }
    }
    if (entity instanceof AcDbBlockReference) {
      if (allowHintPrune && remaining === 0 && localHint) {
        const extents = hintExtents(entity, context)
        // Spatial hints are XY-only (childBoxHint uses z: 0). A full 3D
        // containsPoint would drop elevated nested INSERTs whose Z range
        // does not include 0 after the parent invert.
        if (
          extents &&
          !extents.isEmpty() &&
          !extentsContainXY(extents, localHint)
        ) {
          continue
        }
      }
      const nested = resolveBlockSubEntityOccurrence(
        entity,
        targetId,
        remaining,
        thisMat,
        hintPoint,
        allowHintPrune,
        context
      )
      if (nested.found) return nested
      remaining = nested.remaining
    }
  }
  activeBlocks.delete(blockTableRecord)
  return { found: undefined, remaining }
}

function collectBlockCenterMarks(
  blockRef: AcDbBlockReference,
  pickPoint: AcGePoint3dLike,
  gsMark?: AcDbObjectId
): AcEdOsnapCenterMark[] {
  if (!gsMark) {
    return collectFromOsnapCenter(blockRef, pickPoint)
  }

  const found = resolveBlockSubEntity(
    blockRef,
    gsMark,
    new AcGeMatrix3d(),
    pickPoint
  )
  if (!found) {
    return collectFromOsnapCenter(blockRef, pickPoint, gsMark)
  }

  const inverse = found.transform.clone().invert()
  const localPick = new AcGePoint3d(pickPoint).applyMatrix4(inverse)
  return collectCenterMarksFromEntity(found.entity, localPick).map(mark =>
    transformMark(mark, found.transform)
  )
}

/**
 * Collects AutoCAD-style center ticks for circular geometry under the cursor.
 *
 * Circle, arc, ellipse, polyline bulge segments, and the same geometry nested
 * in block references each contribute a center.
 */
export function collectCenterMarksFromEntity(
  entity: AcDbEntity,
  pickPoint: AcGePoint3dLike,
  gsMark?: AcDbObjectId
): AcEdOsnapCenterMark[] {
  if (entity instanceof AcDbBlockReference) {
    return collectBlockCenterMarks(entity, pickPoint, gsMark)
  }
  if (entity instanceof AcDbCircle) {
    return [markFromPoint(entity.center)]
  }
  if (entity instanceof AcDbArc) {
    return [markFromPoint(entity.center)]
  }
  if (entity instanceof AcDbEllipse) {
    return [markFromPoint(entity.center)]
  }
  if (entity instanceof AcDbPolyline || entity instanceof AcDb2dPolyline) {
    const mark = collectPolylineArcCenter(entity, pickPoint)
    return mark ? [mark] : []
  }
  return collectFromOsnapCenter(entity, pickPoint, gsMark)
}

/** Appends newly hovered centers without dropping marks acquired earlier. */
export function mergeAcquiredCenterMarks(
  existing: readonly AcEdOsnapCenterMark[],
  incoming: readonly AcEdOsnapCenterMark[]
): AcEdOsnapCenterMark[] {
  if (incoming.length === 0) {
    return existing.length <= ACED_MAX_ACQUIRED_CENTER_MARKS
      ? (existing as AcEdOsnapCenterMark[])
      : existing.slice(-ACED_MAX_ACQUIRED_CENTER_MARKS)
  }

  const merged = [...existing]
  let changed = existing.length > ACED_MAX_ACQUIRED_CENTER_MARKS
  for (const mark of incoming) {
    const idx = merged.findIndex(item => centerMarksCoincide(item, mark))
    if (idx >= 0) {
      if (idx !== merged.length - 1) {
        const [kept] = merged.splice(idx, 1)
        merged.push(kept!)
        changed = true
      }
    } else {
      merged.push(mark)
      changed = true
    }
  }

  if (merged.length > ACED_MAX_ACQUIRED_CENTER_MARKS) {
    return merged.slice(merged.length - ACED_MAX_ACQUIRED_CENTER_MARKS)
  }
  return changed ? merged : (existing as AcEdOsnapCenterMark[])
}

export function centerMarksCoincide(
  mark: AcGePoint2dLike,
  snap: AcGePoint2dLike,
  tol = 1e-8
) {
  return hypot2(mark.x, mark.y, snap.x, snap.y) <= tol
}
