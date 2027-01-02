import { availableParallelism } from 'node:os'

import {
  ACEX_HTML_BACKGROUND_BLACK,
  ACEX_HTML_BACKGROUND_WHITE,
  acexHtmlApplyBackground,
  type AcExHtmlBackground,
  acexHtmlBuildSnapshotFromExportScene,
  type AcExHtmlExportLayoutInput,
  type AcExHtmlExportSceneInput,
  acexHtmlIsEmptyPaperSpaceLayout,
  acexHtmlListDatabaseLayouts,
  acexHtmlResolveBackground,
  acexHtmlResolveShowLineWeight,
  type AcExHtmlSnapshot
} from '@mlightcad/cad-html-core'
import {
  AcDbBlockReference,
  type AcDbDatabase,
  type AcDbEntity,
  AcDbViewport,
  AcGiLineWeight
} from '@mlightcad/data-model'
import {
  AcTrBatchedGroup,
  actrClearDrawOrderZAllocator,
  type AcTrDirectEntityMeta,
  AcTrEntity,
  AcTrGroup,
  AcTrMTextRenderer,
  AcTrRenderer,
  actrReserveEntityDrawOrderZ,
  actrSetDrawOrderZAllocator,
  actrTryBuildDirectEntityMeta,
  AcTrViewportView
} from '@mlightcad/three-renderer'
import * as THREE from 'three'
import type { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import type { AcExHtmlExporterOptions } from './exportOptions.js'
import {
  preloadDrawingFonts,
  setupExportTextRendering
} from './nodeFontLoader.js'
import { withWorkingDatabase } from './withWorkingDatabase.js'

/** @internal Exported for unit tests. */
export interface LayerBucket {
  group: AcTrBatchedGroup
}

/** @internal Exported for unit tests. */
export interface LayoutBucket {
  btrId: string
  isModelSpace: boolean
  layers: Map<string, LayerBucket>
  /** INSERT object id → INSERT's own layer name (for freeze reparent). */
  insertLayerByObjectId: Map<string, string>
}

/** @internal Exported for unit tests. */
export interface PendingDraw {
  drawn: AcTrEntity
  /** Layout that owns the entity (multi-layer INSERTs fan out into it). */
  layout: LayoutBucket
  /** The database entity's own layer. */
  layerName: string
}

/**
 * Matches the viewer's deferred glyph pool. Node has no UI to protect, so we
 * scale with CPU count (capped) — serial `await asyncDraw` was the main reason
 * this path was slower than Playwright for text-heavy drawings.
 */
const ASYNC_DRAW_CONCURRENCY = Math.max(8, Math.min(32, availableParallelism()))

/**
 * Applies {@link AcExHtmlExporterOptions.drawNoPlotLayers} for the duration of
 * `fn`, then restores the previous policy.
 *
 * `AcDbDatabase` only sets the flag through `read()` options and exposes no
 * public setter; headless callers that already hold a database still need the
 * same no-plot default as {@link exportFileToHtml} (show by default).
 */
async function withDrawNoPlotLayers<T>(
  database: AcDbDatabase,
  drawNoPlotLayers: boolean,
  fn: () => Promise<T>
): Promise<T> {
  const host = database as unknown as { _drawNoPlotLayers: boolean }
  const previous = host._drawNoPlotLayers
  host._drawNoPlotLayers = drawNoPlotLayers
  try {
    return await fn()
  } finally {
    host._drawNoPlotLayers = previous
  }
}

/**
 * Converts an open database into an ACEX snapshot without a browser view.
 */
export async function convertDatabaseToSnapshot(
  database: AcDbDatabase,
  options: AcExHtmlExporterOptions = {}
): Promise<AcExHtmlSnapshot> {
  // Default true: match on-screen open / desktop AutoCAD display. Pass
  // `drawNoPlotLayers: false` to omit Defpoints / no-plot layers (plot style).
  const drawNoPlotLayers = options.drawNoPlotLayers !== false
  return withWorkingDatabase(database, () =>
    withDrawNoPlotLayers(database, drawNoPlotLayers, () =>
      withExportBatchGrowth(() =>
        convertOpenDatabaseToSnapshot(database, options)
      )
    )
  )
}

/**
 * Batch buffer growth factor while converting. The viewer default (1.25x)
 * keeps spare capacity low, but large text/hatch batches then re-copy about
 * five times their final size while they grow. Export batches are dropped
 * right after the snapshot, so trade that transient spare capacity for far
 * less copying.
 */
const EXPORT_BATCH_GROWTH_FACTOR = 2

/**
 * Runs `fn` with {@link EXPORT_BATCH_GROWTH_FACTOR}, then restores the
 * previous process-wide batch growth factor.
 */
async function withExportBatchGrowth<T>(fn: () => Promise<T>): Promise<T> {
  const previous = AcTrBatchedGroup.bufferGrowthFactor
  AcTrBatchedGroup.bufferGrowthFactor = EXPORT_BATCH_GROWTH_FACTOR
  try {
    return await fn()
  } finally {
    AcTrBatchedGroup.bufferGrowthFactor = previous
  }
}

async function convertOpenDatabaseToSnapshot(
  database: AcDbDatabase,
  options: AcExHtmlExporterOptions
): Promise<AcExHtmlSnapshot> {
  const exportInvisibleLayers = options.exportInvisibleLayers !== false
  const exportLayouts = options.exportLayouts !== false
  const exportEmptyLayouts = options.exportEmptyLayouts === true
  const width = options.width ?? 1920
  const height = options.height ?? 1080

  const tFonts = performance.now()
  // TEXT/MTEXT (and glyph linetypes) require an initialized main-thread
  // AcTrMTextRenderer plus a Node-capable FontLoader before worldDraw/asyncDraw.
  const fonts = await setupExportTextRendering({
    fontsDir: options.fontsDir,
    fontsUrl: options.fontsUrl,
    fontsMode: options.fontsMode
  })
  await preloadDrawingFonts(database, fonts)
  const fontsMs = performance.now() - tFonts

  const renderer = AcTrRenderer.createForExport({ width, height })
  // Match AcTrView2d: later entities (e.g. TEXT after WIPEOUT) get a higher Z
  // so depth testing keeps AutoCAD creation-order occlusion. Without this,
  // offline HTML paints all batches at Z=0 and mesh fills cover later linework.
  actrSetDrawOrderZAllocator(() => renderer.allocateDrawOrderZ())
  try {
    renderer.context.database = database
    // Match the live viewer, PDF and SVG. CELTSCALE is not applied: it only
    // seeds the linetype scale of new entities.
    renderer.ltscale = database.ltscale
    // `'follow'` (default) matches the live viewer: HTML strokes follow the
    // drawing LWDISPLAY flag. `'show'` / `'hide'` override that flag.
    renderer.showLineWeight = acexHtmlResolveShowLineWeight(
      options.lineWeight,
      database.lwdisplay
    )
    // Bake ACI 7 against one known canvas, then remap. `'space'` is drawn on
    // black and paper layouts are remapped to white afterwards — changing the
    // renderer background mid-draw would repaint geometry already captured.
    const backgroundMode: AcExHtmlBackground = acexHtmlResolveBackground(
      options.background
    )
    const background =
      backgroundMode === 'white'
        ? ACEX_HTML_BACKGROUND_WHITE
        : ACEX_HTML_BACKGROUND_BLACK
    renderer.currentBackgroundColor = background
    // Browser glyph draws yield every 32ms so the UI can paint. That timer
    // delay only slows a headless export.
    renderer.context.yieldDuringAsyncDraw = false

    const modelSpace = database.tables.blockTable.modelSpace
    const modelSpaceBtrId = modelSpace.objectId
    const tableLayouts = acexHtmlListDatabaseLayouts(database)

    const layoutBtrIds: string[] = []
    if (!exportLayouts) {
      layoutBtrIds.push(modelSpaceBtrId)
    } else {
      const seen = new Set<string>()
      for (const layout of tableLayouts) {
        if (seen.has(layout.blockTableRecordId)) continue
        seen.add(layout.blockTableRecordId)
        if (
          !exportEmptyLayouts &&
          acexHtmlIsEmptyPaperSpaceLayout(
            database,
            layout.blockTableRecordId,
            modelSpaceBtrId
          )
        ) {
          continue
        }
        layoutBtrIds.push(layout.blockTableRecordId)
      }
      // Prefer membership in the export list over `seen`: empty paper tabs
      // are marked seen before they are skipped, and some drawings omit the
      // Model layout row entirely.
      if (!layoutBtrIds.includes(modelSpaceBtrId)) {
        layoutBtrIds.unshift(modelSpaceBtrId)
      }
    }

    const layoutBuckets = new Map<string, LayoutBucket>()
    const pendingDraws: PendingDraw[] = []

    const tWorldDraw = performance.now()
    for (const btrId of layoutBtrIds) {
      const block = database.tables.blockTable.getIdAt(btrId)
      if (!block) continue

      const bucket: LayoutBucket = {
        btrId,
        isModelSpace: btrId === modelSpaceBtrId,
        layers: new Map(),
        insertLayerByObjectId: new Map()
      }
      layoutBuckets.set(btrId, bucket)

      // Start each layout's draw-order counter at 0 so paper-space layouts
      // retain full float32 key precision even after large model spaces.
      renderer.resetDrawOrderZ()

      const entityIterator =
        typeof block.newDrawOrderIterator === 'function'
          ? block.newDrawOrderIterator()
          : block.newIterator()
      for (const entity of entityIterator) {
        if (!shouldConvertEntity(entity, database, exportInvisibleLayers)) {
          // Viewport layers hide the border only; still reserve the paper
          // draw-order slot so HTML can stack model content with paper ink.
          if (
            entity instanceof AcDbViewport &&
            entity.visibility !== false &&
            !AcTrViewportView.isDefaultPaperSpaceViewport(entity)
          ) {
            actrReserveEntityDrawOrderZ(String(entity.objectId ?? ''))
          }
          continue
        }
        if (
          entity instanceof AcDbViewport &&
          AcTrViewportView.isDefaultPaperSpaceViewport(entity)
        ) {
          continue
        }

        const layerName = entity.layer || '0'
        if (entity instanceof AcDbBlockReference) {
          bucket.insertLayerByObjectId.set(entity.objectId, layerName)
        }
        const layerBucket = getLayerBucket(bucket, layerName)

        // Direct appends commit now, async draws only after settlePendingDraws;
        // fix the key in iteration order so commit order cannot reorder them.
        actrReserveEntityDrawOrderZ(String(entity.objectId ?? ''))
        const direct = actrTryBuildDirectEntityMeta(entity, renderer)
        if (direct) {
          try {
            const added = appendDirectEntity(layerBucket.group, direct)
            if (added) {
              continue
            }
          } finally {
            direct.geometry.dispose()
          }
        }

        const drawn = worldDrawEntity(entity, renderer)
        if (!drawn) continue
        // Glyph InstancedMeshes are parented by layout owner. Set it before
        // asyncDraw so nested block text walks out to this layout.
        drawn.ownerId = btrId
        // Defer asyncDraw so glyph/INSERT finalize runs with bounded concurrency
        // (serial await was multi-minute on text-heavy DWGs).
        pendingDraws.push({ drawn, layout: bucket, layerName })
      }
    }
    const worldDrawMs = performance.now() - tWorldDraw

    const tAsyncDraw = performance.now()
    await settlePendingDraws(pendingDraws, ASYNC_DRAW_CONCURRENCY)
    const asyncDrawMs = performance.now() - tAsyncDraw
    // Faces requested while drawing (inline MText font changes, …) are not in
    // the preload list; strict offline mode must not export without them.
    fonts.assertFontsAvailable()

    // setupExportTextRendering disables mesh-glyph InstancedMesh; if that ever
    // changes, flush pending placements into layer groups before snapshot.
    flushMeshGlyphInstancesIntoLayouts(layoutBuckets)

    const layerMeta = collectLayerMeta(database)
    const frozenLayers = layerMeta
      .filter(layer => !layer.visible)
      .map(layer => layer.name)
      .filter(name => {
        const layer = database.tables.layerTable.getAt(name)
        return layer?.isFrozen === true
      })
    const layouts: AcExHtmlExportLayoutInput[] = []
    for (const btrId of layoutBtrIds) {
      const bucket = layoutBuckets.get(btrId)
      layouts.push({
        btrId,
        isModelSpace: btrId === modelSpaceBtrId,
        layers: bucket
          ? [...bucket.layers.entries()].map(([name, layer]) => ({
              name,
              root: layer.group as unknown as THREE.Object3D
            }))
          : [],
        insertLayerByObjectId: bucket?.insertLayerByObjectId
      })
    }

    const scene: AcExHtmlExportSceneInput = {
      layers: layerMeta,
      frozenLayers,
      layouts,
      activeLayoutBtrId: modelSpaceBtrId,
      modelSpaceBtrId
    }

    const tSnapshot = performance.now()
    const snapshot = acexHtmlBuildSnapshotFromExportScene(database, scene, {
      title: options.title,
      background,
      locale: options.locale ?? 'en',
      exportInvisibleLayers,
      exportLayouts,
      exportEmptyLayouts,
      initialView: options.initialView,
      fitBox: options.fitBox,
      viewerMode: options.viewerMode ?? 'measure',
      enable3DNavigation: options.enable3DNavigation === true,
      canvasAspectRatio: width / height
    })
    acexHtmlApplyBackground(snapshot, background, backgroundMode)
    const snapshotMs = performance.now() - tSnapshot

    console.info(
      `[cad-html-exporter] convert timings: fonts=${fontsMs.toFixed(0)}ms worldDraw=${worldDrawMs.toFixed(0)}ms asyncDraw=${asyncDrawMs.toFixed(0)}ms (n=${pendingDraws.length}, concurrency=${ASYNC_DRAW_CONCURRENCY}) snapshot=${snapshotMs.toFixed(0)}ms`
    )

    return snapshot
  } finally {
    actrClearDrawOrderZAllocator()
  }
}

/**
 * Parents any pending mesh-glyph InstancedMeshes under export layer groups.
 * Normally a no-op because {@link setupExportTextRendering} disables
 * instancing; kept as a safety net if that default changes.
 */
function flushMeshGlyphInstancesIntoLayouts(
  layoutBuckets: Map<string, LayoutBucket>
): void {
  const mtext = AcTrMTextRenderer.getInstance()
  if (!mtext.getMeshGlyphInstancing()) {
    return
  }
  const layerGroups = new Map<string, THREE.Object3D>()
  // Prefer model-space when the same layer name exists in multiple layouts.
  const ordered = [...layoutBuckets.values()].sort(
    (a, b) => Number(b.isModelSpace) - Number(a.isModelSpace)
  )
  for (const bucket of ordered) {
    for (const [name, layer] of bucket.layers) {
      if (!layerGroups.has(name)) {
        layerGroups.set(name, layer.group as unknown as THREE.Object3D)
      }
    }
  }
  const fallback = new THREE.Group()
  const { placements } = mtext.flushMeshGlyphInstances(
    fallback,
    (name, ownerId) => {
      const owner = ownerId?.trim()
      if (owner) {
        const layout = layoutBuckets.get(owner)
        const layer = layout?.layers.get(name)
        if (layer) {
          return layer.group as unknown as THREE.Object3D
        }
        if (layout) {
          return null
        }
      }
      return layerGroups.get(name)
    }
  )
  if (placements > 0) {
    console.info(
      `[cad-html-exporter] mesh glyph InstancedMesh flush: placements=${placements}`
    )
  }
}

/**
 * Finalizes deferred glyph/group geometry with a bounded worker pool, then
 * commits each entity into its layer batch group.
 *
 * `asyncDraw` stays concurrent for throughput, but {@link commitDrawnEntity}
 * always runs in original iterator order. Draw-order Z is allocated at
 * commit time; committing by completion order let a slow IMAGE (missing-file
 * path label) land *after* a fast WIPEOUT and paint on top of the mask.
 *
 * @internal Exported for unit tests.
 */
export async function settlePendingDraws(
  items: PendingDraw[],
  concurrency: number
): Promise<void> {
  if (items.length === 0) return

  let next = 0
  let failed = 0
  const ready = new Array<boolean>(items.length).fill(false)
  const workerCount = Math.max(1, Math.min(concurrency, items.length))
  const workers = Array.from({ length: workerCount }, async () => {
    while (next < items.length) {
      const index = next++
      const item = items[index]
      try {
        await item.drawn.asyncDraw()
        ready[index] = true
      } catch {
        failed += 1
        item.drawn.dispose()
      }
    }
  })
  await Promise.all(workers)

  // Preserve AutoCAD creation-order occlusion (WIPEOUT over earlier IMAGE).
  for (let i = 0; i < items.length; i++) {
    if (ready[i]) {
      commitDrawnEntity(items[i])
    }
  }

  if (failed > 0) {
    console.warn(
      `[cad-html-exporter] ${failed} entities failed during asyncDraw and were omitted`
    )
  }
}

function getLayerBucket(layout: LayoutBucket, layerName: string): LayerBucket {
  let layerBucket = layout.layers.get(layerName)
  if (!layerBucket) {
    layerBucket = { group: new AcTrBatchedGroup() }
    layout.layers.set(layerName, layerBucket)
  }
  return layerBucket
}

/**
 * Adds a drawn entity to its layer batch group(s).
 *
 * Multi-layer groups (INSERTs whose block definition holds entities on other
 * layers) are split per source layer, exactly like `AcTrView2d.handleGroup`
 * does for the live viewer. Without this, nested geometry on Off/Frozen layers
 * was baked into the INSERT layer and stayed visible in the HTML viewer.
 * Every fragment keeps the INSERT object id, so selection and the frozen-INSERT
 * reparent in the snapshot collector still map back to the reference.
 *
 * @internal Exported for unit tests.
 */
export function commitDrawnEntity(item: PendingDraw): void {
  const { drawn, layout, layerName } = item
  if (!(drawn instanceof AcTrGroup) || drawn.isOnTheSameLayer) {
    getLayerBucket(layout, layerName).group.addEntity(drawn)
    return
  }

  const children = drawn.children
  const byLayer = new Map<string, THREE.Object3D[]>()
  for (const child of children) {
    const childLayer = child.userData.layerName as string | undefined
    // Block-definition entities on layer "0" inherit the INSERT layer.
    const effective = !childLayer || childLayer === '0' ? layerName : childLayer
    const list = byLayer.get(effective)
    if (list) {
      list.push(child)
    } else {
      byLayer.set(effective, [child])
    }
  }
  if (byLayer.size <= 1) {
    getLayerBucket(layout, layerName).group.addEntity(drawn)
    return
  }

  // Reparent directly: Object3D.add/remove is O(n) per child and INSERTs can
  // hold >100k children.
  drawn.children = []
  for (const child of children) {
    child.parent = null
  }
  for (const [fragmentLayer, objects] of byLayer) {
    const fragment = new AcTrEntity(drawn.renderContext)
    fragment.matrix.copy(drawn.matrix)
    fragment.matrixAutoUpdate = false
    fragment.matrixWorldNeedsUpdate = true
    fragment.objectId = drawn.objectId
    fragment.ownerId = drawn.ownerId
    fragment.layerName = fragmentLayer
    fragment.visible = drawn.visible
    fragment.userData.insertLayerName = layerName
    // Annotative INSERTs are kept unbatched by the INSERT-root marker so paper
    // viewports can rescale them; every fragment shares the INSERT matrix, so
    // each one scales about the same insertion point.
    if (drawn.userData.annotationScale) {
      fragment.userData.annotationScale = drawn.userData.annotationScale
    }
    // The content is cut already; the payload still marks the fragments of a
    // clipped INSERT (same as AcTrView2d.commitGroupFragments).
    if (drawn.userData.spatialClip) {
      fragment.userData.spatialClip = drawn.userData.spatialClip
    }
    for (let i = 0; i < objects.length; i++) {
      fragment.add(objects[i])
    }
    fragment.updateMatrixWorld(true)
    getLayerBucket(layout, fragmentLayer).group.addEntity(fragment)
  }
  // Do not dispose `drawn`: with `children` emptied, AcTrGroup.dispose treats
  // every source entity as detached and would dispose geometry and shared
  // style-cache materials (hatch pattern textures are refcounted on material
  // dispose) that now live in the fragments. The empty shell is just dropped.
}

/** @internal Exported for unit tests. */
export function shouldConvertEntity(
  entity: AcDbEntity,
  database: AcDbDatabase,
  exportInvisibleLayers: boolean
): boolean {
  if (entity.visibility === false) {
    return false
  }
  if (exportInvisibleLayers) {
    return true
  }
  const layerName = entity.layer || '0'
  const layer = database.tables.layerTable.getAt(layerName)
  if (!layer) {
    return true
  }
  if (entity instanceof AcDbBlockReference) {
    // Match AcTrEntityDisplayController: Off still converts so nested
    // geometry on other layers can remain visible; Freeze skips the whole
    // reference when invisible layers are omitted from the snapshot.
    return !layer.isFrozen
  }
  // Viewport layers hide the rectangular border only. Content descriptors are
  // collected separately, so skipping a closed/frozen viewport still leaves
  // model geometry visible through that window.
  return !layer.isOff && !layer.isFrozen
}

function collectLayerMeta(database: AcDbDatabase) {
  const layers: { name: string; color: number; visible: boolean }[] = []
  const table = database.tables.layerTable
  if (!table?.newIterator) {
    return layers
  }
  for (const layer of table.newIterator()) {
    layers.push({
      name: layer.name,
      color: layer.color?.RGB ?? 0xffffff,
      visible: !layer.isOff && !layer.isFrozen
    })
  }
  return layers
}

/**
 * Runs {@link AcDbEntity.worldDraw}, forcing rectangular viewport borders to
 * AutoCAD's device hairline (object / layer lineweights do not apply).
 */
function worldDrawEntity(
  entity: AcDbEntity,
  renderer: AcTrRenderer
): AcTrEntity | null {
  if (entity instanceof AcDbViewport && entity.shouldDrawRectangularBorder()) {
    const previousWeight = entity.lineWeight
    entity.lineWeight = AcGiLineWeight.LineWeight000
    try {
      return entity.worldDraw(renderer) as AcTrEntity | null
    } finally {
      entity.lineWeight = previousWeight
    }
  }
  const drawn = entity.worldDraw(renderer) as AcTrEntity | null
  if (drawn instanceof AcTrGroup) {
    drawn.applySpatialClip()
  }
  return drawn
}

function appendDirectEntity(
  group: AcTrBatchedGroup,
  meta: AcTrDirectEntityMeta
): boolean {
  const options = {
    objectId: meta.objectId,
    visible: meta.visible,
    position: meta.position
  }
  if (meta.kind === 'lineFat') {
    return group.appendLine2Geometry(
      meta.geometry as LineSegmentsGeometry,
      meta.material,
      meta.worldOffset,
      options
    )
  }
  if (meta.kind === 'lineBasic') {
    return group.appendLineGeometry(
      meta.geometry as THREE.BufferGeometry,
      meta.material,
      meta.worldOffset,
      options
    )
  }
  if (meta.kind === 'point') {
    return group.appendPointGeometry(
      meta.geometry as THREE.BufferGeometry,
      meta.material,
      meta.worldOffset,
      options
    )
  }
  if (meta.kind === 'mesh') {
    return group.appendMeshGeometry(
      meta.geometry as THREE.BufferGeometry,
      meta.material,
      meta.worldOffset,
      options
    )
  }
  return false
}
