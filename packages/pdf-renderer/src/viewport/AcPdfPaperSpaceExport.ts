import {
  AcDbBlockReference,
  type AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbEntity,
  AcDbRenderingCache,
  AcDbViewport,
  AcGePoint3d,
  AcGiLineWeight
} from '@mlightcad/data-model'

import {
  AcPdfEntity,
  acPdfSortEntitiesByDrawOrder
} from '../renderer/AcPdfEntity.js'
import type { AcPdfRenderer } from '../renderer/AcPdfRenderer.js'
import {
  acPdfApplyDatabaseLayerVisibility,
  acPdfResolveDatabaseLayerNames
} from './AcPdfLayerVisibility.js'
import {
  buildModelToPaperMatrix,
  isDefaultPaperSpaceViewport,
  resolveViewportBoxes,
  resolveViewportFrozenLayers
} from './AcPdfPaperViewport.js'
import { AcPdfViewportContent } from './AcPdfViewportContent.js'

/**
 * Attaches common PDF metadata copied from the source database entity.
 */
export function attachPdfEntityMeta(
  drawable: AcPdfEntity,
  entity: AcDbEntity,
  typeName: string
): void {
  if (!drawable.objectId) {
    drawable.objectId = entity.objectId
  }
  const layer = (entity as { layer?: string }).layer
  if (!drawable.layerName && layer) {
    drawable.layerName = layer
  }
  drawable.entityType = typeName
  if (entity instanceof AcDbBlockReference) {
    drawable.entityType = 'INSERT'
    drawable.insertName =
      (entity as { blockName?: string }).blockName ?? typeName
  }
}

export interface AcPdfCollectBlockRootsOptions {
  /**
   * Optional callback invoked when a paper-space {@link AcDbViewport} is
   * encountered during block draw-order traversal so viewport model content
   * and optional border interleave with surrounding paper-space geometry.
   */
  resolveViewport?: (
    viewport: AcDbViewport
  ) => readonly AcPdfEntity[] | undefined
}

/**
 * Walks one block's entities in AutoCAD draw order (`SORTENTSTABLE` / handle
 * order) into PDF drawables.
 */
function walkBlockDrawables(
  block: AcDbBlockTableRecord,
  renderer: AcPdfRenderer,
  options?: AcPdfCollectBlockRootsOptions
): AcPdfEntity[] {
  const roots: AcPdfEntity[] = []
  const iterator =
    typeof block.newDrawOrderIterator === 'function'
      ? block.newDrawOrderIterator()
      : block.newIterator()
  for (const entity of iterator) {
    if (entity instanceof AcDbViewport) {
      const resolved = options?.resolveViewport?.(entity)
      if (resolved && resolved.length > 0) {
        roots.push(...resolved)
      }
      continue
    }
    const typeName = String(
      (entity as { type?: string }).type ??
        (entity as { dxfTypeName?: string }).dxfTypeName ??
        ''
    )
    const drawable = entity.worldDraw(renderer)
    if (drawable instanceof AcPdfEntity) {
      attachPdfEntityMeta(drawable, entity, typeName)
      roots.push(drawable)
    }
  }
  return roots
}

/** Max rebuilds while async glyph/font/image work keeps appearing. */
const COLLECT_DEFERRED_PASSES = 8

/**
 * Walks a block until INSERT cache templates capture filled text ops.
 *
 * `AcDbRenderingCache` stores the first-drawn template by reference, then
 * hands each INSERT a `fastDeepClone`. Text/mtext fill their op lists in
 * microtasks (`awaitPending`). Cloning beforehand copies empty `_ops`
 * arrays, so labels inside blocks never appear in the PDF.
 *
 * Nested INSERTs make a single warm-up pass insufficient: a parent template
 * caches *clones* of child blocks, so waiting only fills the child templates
 * while the parent's nested clones stay empty. Rebuilding from a cleared
 * cache after fonts/glyphs are warm lets leaf text paint synchronously, so
 * parents clone already-filled children. Loop until a pass schedules no
 * deferred work.
 *
 * When the deferred budget is exhausted, up to two settle rebuilds still run
 * after the last `awaitPending`. Glyphs that land only on that await must not
 * be returned as the pre-await INSERT clones (empty `_ops`) — a final sync
 * walk captures filled leaf ops (elevation labels inside INSERTs, etc.).
 */
export async function collectBlockRoots(
  block: AcDbBlockTableRecord,
  renderer: AcPdfRenderer,
  options?: AcPdfCollectBlockRootsOptions
): Promise<AcPdfEntity[]> {
  const roots = await collectBlockRootsUnresolved(block, renderer, options)
  const database =
    (renderer.context.database as AcDbDatabase | undefined) ?? block.database
  acPdfResolveDatabaseLayerNames(roots, database)
  return roots
}

async function collectBlockRootsUnresolved(
  block: AcDbBlockTableRecord,
  renderer: AcPdfRenderer,
  options?: AcPdfCollectBlockRootsOptions
): Promise<AcPdfEntity[]> {
  let roots: AcPdfEntity[] = []
  let hadDeferred = false
  const maxPasses = COLLECT_DEFERRED_PASSES + 2
  for (let pass = 0; pass < maxPasses; pass++) {
    roots = walkCollectPass(block, renderer, options)
    hadDeferred = renderer.endCollectPass()
    await renderer.awaitPending()
    if (!hadDeferred) {
      return acPdfSortEntitiesByDrawOrder(roots)
    }
  }
  // Last await may have filled glyph/font caches while `roots` still hold
  // empty pre-await clones. One more sync walk so INSERT clones capture
  // already-warm leaf ops. Pair begin/end so `_accumulateEntities` is not
  // left false for later reuse of the same renderer.
  roots = walkCollectPass(block, renderer, options)
  renderer.endCollectPass()
  return acPdfSortEntitiesByDrawOrder(roots)
}

function walkCollectPass(
  block: AcDbBlockTableRecord,
  renderer: AcPdfRenderer,
  options?: AcPdfCollectBlockRootsOptions
): AcPdfEntity[] {
  AcDbRenderingCache.instance.clear()
  renderer.resetCollected()
  renderer.beginCollectPass()
  return walkBlockDrawables(block, renderer, options)
}

/**
 * Walks model space and returns PDF drawables for viewport reuse.
 *
 * Applies database Off / Frozen layer visibility so shared model trees used by
 * paper-space viewports omit closed layers (matching AutoCAD plot).
 */
export async function collectModelSpaceRoots(
  db: AcDbDatabase,
  renderer: AcPdfRenderer
): Promise<AcPdfEntity[]> {
  const roots = await collectBlockRoots(
    db.tables.blockTable.modelSpace,
    renderer
  )
  acPdfApplyDatabaseLayerVisibility(roots, db)
  return roots
}

/**
 * Builds clipped, model→paper transformed content for one user viewport.
 *
 * `resolveModelRoots` is invoked only for viewports that actually show model
 * geometry, so layouts without usable viewports never traverse model space.
 * The returned content paints the shared roots on demand — no per-viewport
 * geometry clone is created.
 */
export function buildViewportModelContent(
  viewport: AcDbViewport,
  resolveModelRoots: () => AcPdfEntity[],
  renderer: AcPdfRenderer,
  options: { plotViewportBorders?: boolean } = {}
): {
  content: AcPdfEntity | undefined
  border: AcPdfEntity | undefined
} | null {
  if (isDefaultPaperSpaceViewport(viewport)) {
    return null
  }
  const boxes = resolveViewportBoxes(viewport)
  if (!boxes) {
    return null
  }

  const matrix = buildModelToPaperMatrix(boxes.paper, boxes.model, boxes.twist)
  const annotationScaleFactor = viewport.toGiViewport().annotationScaleFactor
  const clipPolygon = viewport.resolveClipBoundary()
  const viewportOff = !viewport.isOn()
  let content: AcPdfEntity | undefined
  if (!viewportOff) {
    content = new AcPdfViewportContent(
      resolveModelRoots(),
      matrix,
      boxes.paper,
      resolveViewportFrozenLayers(viewport),
      annotationScaleFactor > 0 ? annotationScaleFactor : undefined,
      // AutoCAD ANNOALLVISIBLE initial value is 1 (show unsupported).
      viewport.database?.annoallvisible !== false,
      clipPolygon
    )
    content.objectId = viewport.objectId
  }

  const plotBorders = options.plotViewportBorders === true
  let border: AcPdfEntity | undefined
  if (plotBorders && viewport.shouldDrawRectangularBorder()) {
    // AutoCAD ignores object / layer lineweights on rectangular viewport
    // frames. Force a device hairline for the worldDraw pass (and restore
    // afterwards) until data-model subWorldDraw does the same for all hosts.
    const previousWeight = viewport.lineWeight
    viewport.lineWeight = AcGiLineWeight.LineWeight000
    let drawn: ReturnType<AcDbViewport['worldDraw']>
    try {
      drawn = viewport.worldDraw(renderer)
    } finally {
      viewport.lineWeight = previousWeight
    }
    if (drawn instanceof AcPdfEntity) {
      border = drawn
    } else if (viewport.database?.isLayerDrawable?.(viewport.layer) !== false) {
      // Legacy converters skipped the border when `number` stayed 0.
      border = synthesizeViewportBorder(renderer, boxes.paper)
    }
    if (border) {
      attachPdfEntityMeta(border, viewport, 'VIEWPORT')
    }
  }

  const database = viewport.database
  if (database) {
    const viewportRoots: AcPdfEntity[] = []
    if (content) viewportRoots.push(content)
    if (border) viewportRoots.push(border)
    acPdfResolveDatabaseLayerNames(viewportRoots, database)
  }

  return {
    content,
    border
  }
}

/**
 * Draws a viewport rectangle when `AcDbViewport.worldDraw` skips it (legacy
 * `number > 1` heuristic).
 */
function synthesizeViewportBorder(
  renderer: AcPdfRenderer,
  paper: { min: { x: number; y: number }; max: { x: number; y: number } }
): AcPdfEntity | undefined {
  // Match AutoCAD: synthesized frames are device hairlines, not layer weight.
  renderer.subEntityTraits.lineWeight = AcGiLineWeight.LineWeight000
  const { min, max } = paper
  const lines = [
    renderer.lines([
      new AcGePoint3d(min.x, min.y, 0),
      new AcGePoint3d(max.x, min.y, 0)
    ]),
    renderer.lines([
      new AcGePoint3d(max.x, min.y, 0),
      new AcGePoint3d(max.x, max.y, 0)
    ]),
    renderer.lines([
      new AcGePoint3d(max.x, max.y, 0),
      new AcGePoint3d(min.x, max.y, 0)
    ]),
    renderer.lines([
      new AcGePoint3d(min.x, max.y, 0),
      new AcGePoint3d(min.x, min.y, 0)
    ])
  ].filter((line): line is AcPdfEntity => line instanceof AcPdfEntity)
  if (lines.length === 0) return undefined
  return renderer.group(lines)
}

/**
 * True when `block` is not model space (paper-space layout BTR).
 */
export function isPaperSpaceBlock(
  db: AcDbDatabase,
  block: AcDbBlockTableRecord
): boolean {
  return block.objectId !== db.tables.blockTable.modelSpace.objectId
}
