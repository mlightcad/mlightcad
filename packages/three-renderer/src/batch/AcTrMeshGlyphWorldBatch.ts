import type { MeshGlyphPlacement } from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

import { getMaterialMetadata } from '../style/AcTrMaterialMetadata.js'
import {
  AcTrMaterialUtil,
  HIGHLIGHT_HOVER_COLOR,
  HIGHLIGHT_SELECT_COLOR
} from '../util/AcTrMaterialUtil.js'
import {
  getHighlightUserData,
  getSceneDrawableUserData
} from '../util/AcTrObjectUserData.js'
import {
  ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
  actrInstallDrawOrderKeyRenderer
} from './AcTrDrawOrderKey.js'
import {
  actrLookupEntityGlyphDrawOrderZ,
  actrNoteDrawOrderKey
} from './AcTrDrawOrderZ.js'
import type { AcTrBatchHighlightKind } from './highlight/index.js'

const _matrix = /*@__PURE__*/ new THREE.Matrix4()
const _world = /*@__PURE__*/ new THREE.Matrix4()
const _box = /*@__PURE__*/ new THREE.Box3()
const _hitPoint = /*@__PURE__*/ new THREE.Vector3()
const _origin = /*@__PURE__*/ new THREE.Vector3()
const _hiddenMatrix = /*@__PURE__*/ new THREE.Matrix4().makeScale(0, 0, 0)

/**
 * World-space cell size for mesh-glyph InstancedMesh buckets.
 *
 * Unit glyphs are shared by character identity, so one letter can appear at
 * both title-block coords (~10³) and sheet coords (~10⁷) in the same layer.
 * Rebasing instance matrices around the bucket origin only helps within the
 * float32 budget of that origin — a 2.8e7 span still quantizes glyph vertices
 * to multi-unit jagged slivers. Quantizing translation into cells keeps every
 * instance's rebased translation inside ~CELL drawing units (eps ≪ 0.01).
 */
const MESH_GLYPH_SPATIAL_CELL = 4096

/**
 * Builds a per-InstancedMesh geometry that **shares** unit-glyph vertex
 * buffers with the mtext-renderer cache.
 *
 * Skip any pre-existing instance* attributes so each InstancedMesh owns a
 * fresh buffer. Vertex `position` / `index` stay aliased.
 */
function acTrShareMeshGlyphGeometryForInstancing(
  source: THREE.BufferGeometry
): THREE.BufferGeometry {
  const shared = new THREE.BufferGeometry()
  for (const name in source.attributes) {
    if (name === 'instanceMatrix' || name === 'instanceColor') {
      continue
    }
    shared.setAttribute(name, source.attributes[name])
  }
  if (source.index) {
    shared.setIndex(source.index)
  }
  if (source.boundingBox) {
    shared.boundingBox = source.boundingBox.clone()
  }
  if (source.boundingSphere) {
    shared.boundingSphere = source.boundingSphere.clone()
  }
  return shared
}

/** Cell indices for a column-major 4×4 translation (elements 12 / 13). */
function acTrMeshGlyphSpatialCell(matrixElements: ArrayLike<number>): {
  cx: number
  cy: number
} {
  const tx = matrixElements[12] ?? 0
  const ty = matrixElements[13] ?? 0
  return {
    cx: Math.floor(tx / MESH_GLYPH_SPATIAL_CELL),
    cy: Math.floor(ty / MESH_GLYPH_SPATIAL_CELL)
  }
}

/**
 * Column-major 4×4 matrix elements accepted by the glyph batch. Enqueue in
 * `Float64Array` whenever the matrix carries world-space translation — large
 * drawing coordinates (georeferenced drawings) do not survive a float32
 * round trip.
 */
export type AcTrGlyphMatrixElements = Float32Array | Float64Array

export interface AcTrMeshGlyphEnqueueMeta {
  /** Database object id of the owning TEXT/MTEXT entity. */
  objectId: string
  /** AutoCAD layer name — InstancedMesh is parented under this layer group. */
  layerName: string
  /**
   * Layout block-table-record id that owns the entity. The same layer name
   * exists on every layout, so model-space and paper-space glyphs must not
   * share one InstancedMesh.
   */
  ownerId?: string
  /** When false, slots are scale-hidden immediately after flush. */
  visible?: boolean
  /**
   * Identity of the drawable that produced these placements (e.g. the glyph
   * entity's uuid). Several TEXT/MTEXT shells share one `objectId` when they
   * live in an INSERT or a TABLE, so a rebuild must drop only its own
   * placements via {@link AcTrMeshGlyphWorldBatch.removeBySourceId}.
   */
  sourceId?: string
}

interface GlyphBatchBucket {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  layerName: string
  /** Layout block-table-record id; empty when the glyph has no layout owner. */
  ownerId: string
  /** World-space column-major matrices. */
  matrices: AcTrGlyphMatrixElements[]
  objectIds: string[]
  /** Parallel to {@link objectIds}; see {@link AcTrMeshGlyphEnqueueMeta.sourceId}. */
  sourceIds: (string | undefined)[]
}

interface LiveSlot {
  mesh: THREE.InstancedMesh
  index: number
  /** Saved matrix while hidden (scale-0 trick). */
  hiddenSaved?: Float32Array
  /**
   * World-space AABB of this glyph placement at {@link flush}.
   * Precise picking tests these individually so a title-block INSERT with
   * border text is not selectable via the empty interior of the union box.
   */
  worldPickBox?: THREE.Box3
  /** See {@link AcTrMeshGlyphEnqueueMeta.sourceId}. */
  sourceId?: string
}

/**
 * Scene-level InstancedMesh builder for TrueType mesh glyphs.
 *
 * Unit glyph geometries stay in the mtext-renderer cache. Each placement
 * contributes a world-space 4×4 matrix, avoiding per-entity `mergeMesh`
 * vertex bake on text-heavy drawings. At {@link flush} each bucket's
 * matrices are rebased around the first placement's translation (carried on
 * the InstancedMesh's `position`) so float32 instance buffers keep sub-unit
 * precision on large-coordinate (georeferenced) drawings.
 *
 * Buckets are keyed by
 * `geometry × material × layer × layout owner × spatial cell` and parented
 * under that layout's layer group so layer on/off works. The spatial cell
 * keeps float32 instance matrices precise when the same character appears
 * both near the origin and at georeferenced / multi-sheet coordinates.
 * Per-entity hide uses the same scale-0 instance-matrix trick as
 * {@link AcTrSharedGeometryBatch}. Selection/hover uses cloned-geometry
 * overlays (same pattern as shared INSERT batches).
 */
export class AcTrMeshGlyphWorldBatch {
  private readonly _buckets = new Map<string, GlyphBatchBucket>()
  private _root: THREE.Group | null = null
  private _placementCount = 0
  /** objectId → instance slots after {@link flush}. */
  private readonly _slotsByObjectId = new Map<string, LiveSlot[]>()
  /**
   * World-space union AABB per selectable objectId, rebuilt on {@link flush}.
   * Broad-phase only ({@link queryObjectIdsIntersectingBox}); precise picks
   * use per-slot {@link LiveSlot.worldPickBox}.
   */
  private readonly _worldPickBoxByObjectId = new Map<string, THREE.Box3>()
  /** objectIds that should start hidden once slots exist. */
  private readonly _startHiddenObjectIds = new Set<string>()
  private readonly _selectedIds = new Set<string>()
  private readonly _hoveredIds = new Set<string>()
  /** Active highlight overlays keyed by entity object id. */
  private readonly _highlightsByObjectId = new Map<string, THREE.Object3D[]>()
  /** Whether compare / reading-mode base tint is active. */
  private _compareEnabled = false
  /** Unchanged / reading-mode base color while compare display is on. */
  private _compareBaseColor = 0x9ca3af
  /** Live InstancedMeshes created by {@link flush}. */
  private readonly _liveMeshes = new Set<THREE.InstancedMesh>()
  /** Style-cache materials before compare tint, keyed by InstancedMesh. */
  private readonly _originalMaterials = new Map<
    THREE.InstancedMesh,
    THREE.Material
  >()
  /** Owned compare-tint clones currently assigned to live meshes. */
  private readonly _compareMaterials = new Set<THREE.Material>()

  get placementCount(): number {
    return this._placementCount
  }

  get bucketCount(): number {
    return this._buckets.size
  }

  /**
   * Queues placements already converted to **world space** (caller bakes
   * MTextObject.position / entity hierarchy into each matrix).
   */
  enqueue(
    worldMatrices: readonly AcTrGlyphMatrixElements[],
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    meta: AcTrMeshGlyphEnqueueMeta
  ): void {
    if (worldMatrices.length === 0 || !geometry) {
      return
    }
    const layerName = meta.layerName || '0'
    const ownerId = meta.ownerId?.trim() || ''
    for (const matrixElements of worldMatrices) {
      const { cx, cy } = acTrMeshGlyphSpatialCell(matrixElements)
      const key = `${geometry.uuid}\0${material.uuid}\0${layerName}\0${ownerId}\0${cx}\0${cy}`
      let bucket = this._buckets.get(key)
      if (!bucket) {
        bucket = {
          geometry,
          material,
          layerName,
          ownerId,
          matrices: [],
          objectIds: [],
          sourceIds: []
        }
        this._buckets.set(key, bucket)
      }
      bucket.matrices.push(matrixElements)
      bucket.objectIds.push(meta.objectId)
      bucket.sourceIds.push(meta.sourceId)
      this._placementCount++
    }
    if (meta.visible === false) {
      this._startHiddenObjectIds.add(meta.objectId)
    }
  }

  /**
   * Builds InstancedMeshes. Prefer parenting under the layout's layer group
   * via `resolveLayerParent`; falls back to `fallbackParent`.
   */
  flush(
    fallbackParent: THREE.Object3D,
    resolveLayerParent?: (
      layerName: string,
      ownerId: string
    ) => THREE.Object3D | undefined | null
  ): THREE.Group | null {
    if (this._buckets.size === 0) {
      return this._root
    }

    if (!this._root) {
      this._root = new THREE.Group()
      this._root.name = 'AcTrMeshGlyphWorldBatch'
      // Keep a bookkeeping root; real meshes hang under layer groups when possible.
      fallbackParent.add(this._root)
    }

    // Object ids that gained slots in this flush; selected/hovered ones need
    // their overlays rebuilt so re-enqueued glyphs (TABLE / INSERT text
    // rebuilt after a font load) stay highlighted with their siblings.
    const flushedObjectIds = new Set<string>()
    for (const bucket of this._buckets.values()) {
      const count = bucket.matrices.length
      if (count === 0) {
        continue
      }
      // Isolate so this InstancedMesh's instanceMatrix does not stomp the
      // shared unit-glyph BufferGeometry used by other flushes / characters.
      if (!bucket.geometry.boundingBox) {
        bucket.geometry.computeBoundingBox()
      }
      const geometry = acTrShareMeshGlyphGeometryForInstancing(bucket.geometry)
      // Clone the style-cache material so batch-highlight onBeforeCompile
      // patches on shared MeshBasicMaterials cannot alter the InstancedMesh
      // program (slotId injection is for BatchedMesh, not glyph instances).
      const material = bucket.material.clone()
      // Path labels must participate in the depth buffer so a later WIPEOUT
      // fill can mask them. Some glyph materials arrive with depthTest off.
      material.depthTest = true
      material.depthWrite = true
      const mesh = new THREE.InstancedMesh(geometry, material, count)
      mesh.frustumCulled = false
      mesh.name = `meshGlyph:${bucket.layerName}`
      // Draw with default opaque pass ordering; the entity draw-order key decides
      // occlusion against wipeouts (do not raise renderOrder above fills).
      mesh.renderOrder = 0
      // Picking goes through {@link intersectsObjectId} so hits map to objectId.
      mesh.raycast = () => {}
      getSceneDrawableUserData(mesh).sharesTemplateGeometry = true
      getSceneDrawableUserData(mesh).bboxIntersectionCheck = true
      // Layer name is encoded in mesh.name / bucket parenting; keep userData typed.

      const local = geometry.boundingBox
      const meshWorldBox = new THREE.Box3()

      // Rebase instance translations around the bucket's first placement so
      // the float32 instance buffer (and the GPU's per-vertex float32 math)
      // only ever sees drawing-extent offsets. The origin rides on
      // `mesh.position`, where the CPU's float64 model-view multiply cancels
      // large georeferenced coordinates against the camera — same origin
      // trick as {@link AcTrBatchedMesh}. Without this, CGCS2000-scale
      // coordinates quantize glyph vertices to 0.25–2 drawing units.
      //
      // Draw-order keys are resolved here (not at enqueue) from the entity
      // band registered in AcTrBatchedGroup.addEntity, so concurrent
      // asyncDraw cannot park IMAGE path glyphs above a later WIPEOUT.
      const first = bucket.matrices[0]
      _origin.set(first[12], first[13], first[14])
      mesh.position.copy(_origin)
      mesh.updateMatrix()
      const drawOrderKeys = new Float32Array(count)
      geometry.setAttribute(
        ACTR_DRAW_ORDER_KEY_ATTRIBUTE,
        new THREE.InstancedBufferAttribute(drawOrderKeys, 1)
      )
      actrInstallDrawOrderKeyRenderer(mesh)

      for (let i = 0; i < count; i++) {
        _matrix.fromArray(bucket.matrices[i])
        const objectId = bucket.objectIds[i]
        const drawOrderKey = actrLookupEntityGlyphDrawOrderZ(objectId) ?? 0
        drawOrderKeys[i] = drawOrderKey
        actrNoteDrawOrderKey(drawOrderKey)

        let placementBox: THREE.Box3 | undefined
        if (local && !local.isEmpty()) {
          // Pick boxes stay world-space: use the full-precision matrix
          // before its translation is rebased below.
          _box.copy(local).applyMatrix4(_matrix)
          meshWorldBox.union(_box)
          let pickBox = this._worldPickBoxByObjectId.get(objectId)
          if (!pickBox) {
            pickBox = new THREE.Box3()
            this._worldPickBoxByObjectId.set(objectId, pickBox)
          }
          pickBox.union(_box)
          placementBox = _box.clone()
        }

        const elements = _matrix.elements
        elements[12] -= _origin.x
        elements[13] -= _origin.y
        elements[14] -= _origin.z
        mesh.setMatrixAt(i, _matrix)

        let slots = this._slotsByObjectId.get(objectId)
        if (!slots) {
          slots = []
          this._slotsByObjectId.set(objectId, slots)
        }
        slots.push({
          mesh,
          index: i,
          worldPickBox: placementBox,
          sourceId: bucket.sourceIds[i]
        })
        flushedObjectIds.add(objectId)
      }
      mesh.instanceMatrix.needsUpdate = true
      if (!meshWorldBox.isEmpty()) {
        // `boundingBox` is mesh-local; shift the world union back by the origin.
        meshWorldBox.min.sub(_origin)
        meshWorldBox.max.sub(_origin)
        mesh.boundingBox = meshWorldBox
      }

      const layerParent = resolveLayerParent?.(bucket.layerName, bucket.ownerId)
      ;(layerParent ?? this._root).add(mesh)
      this._liveMeshes.add(mesh)
      // Owned clone from above — compare tint restores to this, dispose frees it.
      this._originalMaterials.set(mesh, material)
    }

    this._buckets.clear()
    this._placementCount = 0

    if (this._startHiddenObjectIds.size > 0) {
      for (const objectId of this._startHiddenObjectIds) {
        this.setVisibleByObjectId(objectId, false)
      }
      this._startHiddenObjectIds.clear()
    }

    for (const objectId of flushedObjectIds) {
      if (this._selectedIds.has(objectId) || this._hoveredIds.has(objectId)) {
        this.syncHighlightForObject(objectId)
      }
    }

    // Reading mode / compare may already be on when glyphs flush after open.
    if (this._compareEnabled) {
      this.syncCompareMaterials()
    }

    return this._root
  }

  /**
   * Updates the draw-order key of every flushed glyph instance owned by
   * `objectId` in place without rebuilding glyph geometry.
   *
   * @param objectId - Owning entity id.
   * @param key - Draw-order key to write into the instanced attribute.
   * @returns `true` when at least one glyph slot was updated.
   */
  setDrawOrderKeyByObjectId(objectId: string, key: number): boolean {
    const slots = this._slotsByObjectId.get(objectId)
    if (!slots || slots.length === 0) return false
    for (const slot of slots) {
      const keys = slot.mesh.geometry.getAttribute(
        ACTR_DRAW_ORDER_KEY_ATTRIBUTE
      ) as THREE.InstancedBufferAttribute | undefined
      if (!keys) continue
      keys.setX(slot.index, key)
      keys.addUpdateRange(slot.index, 1)
      keys.needsUpdate = true
    }
    actrNoteDrawOrderKey(key)
    return true
  }

  /**
   * Tints every mesh-glyph InstancedMesh to the compare / reading-mode base
   * color. Shared template glyphs have no packed slot uniforms, so the whole
   * drawable swaps to a cloned material (same approach as
   * {@link AcTrSharedGeometryBatch.setCompareDisplayColors}).
   *
   * @param options.enabled - Whether compare / reading-mode tinting is active.
   * @param options.baseColor - Unchanged-entity / reading-mode color.
   */
  setCompareDisplayColors(options: { enabled: boolean; baseColor?: number }) {
    this._compareEnabled = options.enabled
    if (options.baseColor != null) {
      this._compareBaseColor = options.baseColor
    }
    this.syncCompareMaterials()
  }

  /**
   * Ray-tests mesh-glyph instances for one entity using per-placement world
   * AABBs cached at {@link flush}. InstancedMeshes are not in
   * {@link AcTrBatchedGroup} slots. Must not use the union AABB alone — title
   * blocks with text along the border would otherwise select anywhere inside.
   */
  intersectsObjectId(objectId: string, raycaster: THREE.Raycaster): boolean {
    if (this._startHiddenObjectIds.has(objectId)) {
      return false
    }
    const slots = this._slotsByObjectId.get(objectId)
    if (!slots?.length) {
      return false
    }
    for (const slot of slots) {
      if (!this.isSlotShown(slot)) continue
      const pickBox = slot.worldPickBox
      if (!pickBox || pickBox.isEmpty()) continue
      if (raycaster.ray.intersectBox(pickBox, _hitPoint) !== null) {
        return true
      }
    }
    return false
  }

  /**
   * Nearest world-pick-box hit for one entity's mesh-glyph instances.
   */
  getObjectIdIntersectionDistance(
    objectId: string,
    raycaster: THREE.Raycaster
  ): number | undefined {
    if (this._startHiddenObjectIds.has(objectId)) {
      return undefined
    }
    const slots = this._slotsByObjectId.get(objectId)
    if (!slots?.length) {
      return undefined
    }
    let nearest = Infinity
    for (const slot of slots) {
      if (!this.isSlotShown(slot)) continue
      const pickBox = slot.worldPickBox
      if (!pickBox || pickBox.isEmpty()) continue
      const point = raycaster.ray.intersectBox(pickBox, _hitPoint)
      if (!point) continue
      const distance = raycaster.ray.origin.distanceTo(point)
      if (
        Number.isFinite(distance) &&
        distance >= raycaster.near &&
        distance <= raycaster.far
      ) {
        nearest = Math.min(nearest, distance)
      }
    }
    return Number.isFinite(nearest) ? nearest : undefined
  }

  /**
   * Object ids whose world pick AABB intersects `box` (2D paper/WCS query).
   * Used when spatial-index child boxes omit mesh-glyph text.
   */
  queryObjectIdsIntersectingBox(box: {
    minX: number
    minY: number
    maxX: number
    maxY: number
  }): string[] {
    const ids: string[] = []
    for (const [objectId, pickBox] of this._worldPickBoxByObjectId) {
      if (pickBox.isEmpty()) continue
      if (
        pickBox.max.x < box.minX ||
        pickBox.min.x > box.maxX ||
        pickBox.max.y < box.minY ||
        pickBox.min.y > box.maxY
      ) {
        continue
      }
      const slots = this._slotsByObjectId.get(objectId)
      if (!slots?.length || slots.every(s => !!s.hiddenSaved)) {
        continue
      }
      ids.push(objectId)
    }
    return ids
  }

  /** Snapshot of world pick boxes after the latest flush (for spatial-index sync). */
  getWorldPickBoxes(): ReadonlyMap<string, THREE.Box3> {
    return this._worldPickBoxByObjectId
  }

  /**
   * Shows or hides all glyph instances belonging to one entity (scale-0).
   * @returns `true` when at least one slot was updated.
   */
  setVisibleByObjectId(objectId: string, visible: boolean): boolean {
    const slots = this._slotsByObjectId.get(objectId)
    if (!slots?.length) {
      return false
    }
    let changed = false
    for (const slot of slots) {
      if (this.writeSlotVisible(slot, visible)) {
        changed = true
      }
    }
    if (changed) {
      // Hidden entities must not keep selection overlays.
      if (!visible) {
        this.clearHighlights(objectId)
      } else {
        this.syncHighlightForObject(objectId)
      }
    }
    return changed
  }

  /**
   * True when this batch owns live or pending mesh-glyph placements for
   * `objectId`. Used by selection/hover so MTEXT canvas masks can skip
   * tinting when glyphs live only in the world InstancedMesh path.
   */
  hasObjectId(objectId: string): boolean {
    if (!objectId) {
      return false
    }
    if (this._slotsByObjectId.has(objectId)) {
      return true
    }
    for (const bucket of this._buckets.values()) {
      if (bucket.objectIds.includes(objectId)) {
        return true
      }
    }
    return false
  }

  /**
   * Tints all mesh-glyph instances for one entity via overlay meshes.
   * Select wins over hover when both are active.
   *
   * @returns `true` when highlight state changed.
   */
  setHighlightByObjectId(
    objectId: string,
    kind: AcTrBatchHighlightKind,
    enabled: boolean
  ): boolean {
    if (!objectId || !this._slotsByObjectId.has(objectId)) {
      return false
    }
    const set = kind === 'select' ? this._selectedIds : this._hoveredIds
    const had = set.has(objectId)
    if (enabled) {
      set.add(objectId)
    } else {
      set.delete(objectId)
    }
    if (had === enabled) {
      // Still refresh when the other kind may have changed effective color.
      const hasOverlay = this._highlightsByObjectId.has(objectId)
      const wantOverlay =
        this._selectedIds.has(objectId) || this._hoveredIds.has(objectId)
      if (hasOverlay === wantOverlay) {
        return false
      }
    }
    this.syncHighlightForObject(objectId)
    return true
  }

  /**
   * Drops not-yet-flushed placements for `objectId` from pending buckets.
   * Jig frames may enqueue under a shared id and never reach {@link flush}
   * until convert drains — without this, every cursor sample appears at once.
   */
  clearPendingByObjectId(objectId: string): boolean {
    if (!objectId) {
      return false
    }
    const removed = this.clearPending(objectId)
    this._startHiddenObjectIds.delete(objectId)
    return removed
  }

  /**
   * Drops pending placements for `objectId`, limited to `sourceId` when given.
   */
  private clearPending(objectId: string, sourceId?: string): boolean {
    if (this._buckets.size === 0) {
      return false
    }
    let removed = false
    for (const [key, bucket] of this._buckets) {
      let write = 0
      for (let i = 0; i < bucket.objectIds.length; i++) {
        if (
          bucket.objectIds[i] === objectId &&
          (sourceId === undefined || bucket.sourceIds[i] === sourceId)
        ) {
          removed = true
          this._placementCount = Math.max(0, this._placementCount - 1)
          continue
        }
        if (write !== i) {
          bucket.objectIds[write] = bucket.objectIds[i]
          bucket.sourceIds[write] = bucket.sourceIds[i]
          bucket.matrices[write] = bucket.matrices[i]
        }
        write++
      }
      if (write === 0) {
        this._buckets.delete(key)
      } else if (write !== bucket.objectIds.length) {
        bucket.objectIds.length = write
        bucket.sourceIds.length = write
        bucket.matrices.length = write
      }
    }
    return removed
  }

  /**
   * Drops the live and pending placements one drawable contributed to
   * `objectId`, keeping those of sibling drawables under the same id.
   *
   * TEXT/MTEXT inside an INSERT or a TABLE all enqueue under the owner's
   * selectable id. A glyph rebuild (asyncDraw / late font slice) must replace
   * only its own glyphs; {@link removeByObjectId} would wipe every sibling
   * and leave just the last text drawn.
   *
   * @param objectId - Selectable object id the placements were enqueued under.
   * @param sourceId - {@link AcTrMeshGlyphEnqueueMeta.sourceId} to remove.
   * @returns `true` when any placement was removed.
   */
  removeBySourceId(objectId: string, sourceId: string): boolean {
    if (!objectId || !sourceId) {
      return false
    }
    const clearedPending = this.clearPending(objectId, sourceId)
    const slots = this._slotsByObjectId.get(objectId)
    if (!slots?.length) {
      return clearedPending
    }
    const kept: LiveSlot[] = []
    const candidateMeshes = new Set<THREE.InstancedMesh>()
    for (const slot of slots) {
      if (slot.sourceId === sourceId) {
        candidateMeshes.add(slot.mesh)
        this.writeSlotVisible(slot, false)
      } else {
        kept.push(slot)
      }
    }
    if (candidateMeshes.size === 0) {
      return clearedPending
    }
    if (kept.length === 0) {
      // Nothing of this object id is left live: same cleanup as removal.
      // Pending placements of siblings (if any) still flush normally.
      this._slotsByObjectId.delete(objectId)
      this._worldPickBoxByObjectId.delete(objectId)
      this.clearHighlights(objectId)
    } else {
      this._slotsByObjectId.set(objectId, kept)
      const pickBox = new THREE.Box3()
      for (const slot of kept) {
        if (slot.worldPickBox) pickBox.union(slot.worldPickBox)
      }
      this._worldPickBoxByObjectId.set(objectId, pickBox)
      // Overlays were cloned per slot; rebuild without the dropped ones.
      this.syncHighlightForObject(objectId)
    }
    this.pruneOrphanMeshes(candidateMeshes)
    return true
  }

  /** Hides and forgets slots for a removed entity. */
  removeByObjectId(objectId: string): boolean {
    const clearedPending = this.clearPendingByObjectId(objectId)
    const slots = this._slotsByObjectId.get(objectId)
    const hadSlots = !!slots?.length
    this._selectedIds.delete(objectId)
    this._hoveredIds.delete(objectId)
    this.clearHighlights(objectId)
    // Collect meshes that may become empty after this objectId is dropped.
    // asyncDraw re-enqueues the same TEXT/MTEXT under a new flush; without
    // pruning, scale-0 "dead" InstancedMeshes accumulate every font wave.
    const candidateMeshes = new Set<THREE.InstancedMesh>()
    if (slots) {
      for (const slot of slots) {
        candidateMeshes.add(slot.mesh)
        this.writeSlotVisible(slot, false)
      }
    }
    this._slotsByObjectId.delete(objectId)
    this._worldPickBoxByObjectId.delete(objectId)
    this._startHiddenObjectIds.delete(objectId)
    if (candidateMeshes.size > 0) {
      this.pruneOrphanMeshes(candidateMeshes)
    }
    return hadSlots || clearedPending
  }

  /**
   * Drops InstancedMeshes that no longer have any tracked slots.
   *
   * Geometry wrappers only alias unit-glyph attributes — never dispose those
   * shared buffers (see {@link disposeLiveMesh}).
   */
  private pruneOrphanMeshes(candidates: Iterable<THREE.InstancedMesh>): void {
    const stillReferenced = new Set<THREE.InstancedMesh>()
    for (const slots of this._slotsByObjectId.values()) {
      for (const slot of slots) {
        stillReferenced.add(slot.mesh)
      }
    }
    for (const mesh of candidates) {
      if (stillReferenced.has(mesh)) {
        continue
      }
      this.disposeLiveMesh(mesh)
    }
  }

  /**
   * Removes one live InstancedMesh without disposing shared unit-glyph
   * vertex attributes aliased by {@link acTrShareMeshGlyphGeometryForInstancing}.
   */
  private disposeLiveMesh(mesh: THREE.InstancedMesh): void {
    mesh.removeFromParent()
    this._liveMeshes.delete(mesh)

    const owned = this._originalMaterials.get(mesh)
    this._originalMaterials.delete(mesh)
    const current = (
      Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    ) as THREE.Material | undefined
    // Prefer the compare-tint path when active; otherwise `current` is the
    // owned base clone already tracked in `_originalMaterials`.
    if (current && this._compareMaterials.has(current)) {
      this._compareMaterials.delete(current)
    }

    // Detach aliased attributes before BufferGeometry.dispose so the
    // mtext-renderer unit-glyph cache keeps its GPU buffers. The draw-order
    // key buffer is owned by this mesh and is freed with it.
    const geometry = mesh.geometry
    for (const name of Object.keys(geometry.attributes)) {
      if (name === ACTR_DRAW_ORDER_KEY_ATTRIBUTE) continue
      geometry.deleteAttribute(name)
    }
    geometry.setIndex(null)

    // InstancedMesh.dispose frees geometry + material; stub material so we
    // can dispose owned / compare clones exactly once below.
    const stub = new THREE.MeshBasicMaterial()
    mesh.material = stub
    mesh.dispose()
    stub.dispose()

    const toDispose = new Set<THREE.Material>()
    if (owned) {
      toDispose.add(owned)
    }
    if (current) {
      toDispose.add(current)
    }
    for (const material of toDispose) {
      material.dispose()
    }
  }

  /**
   * Repaints owned InstancedMesh material clones that track ACI-7 / canvas
   * foreground. Style-manager `changeForeground` only updates cache entries;
   * flush clones those materials so layout / SWITCHBG must reach here too.
   *
   * @param color - Resolved foreground RGB for the current canvas background.
   */
  repaintForegroundMaterials(color: number): void {
    const threeColor = new THREE.Color(color)
    for (const material of this._originalMaterials.values()) {
      if (getMaterialMetadata(material).isForeground !== true) {
        continue
      }
      AcTrMaterialUtil.setMaterialColor(material, threeColor)
    }
    // Pending buckets still reference style-cache materials; those are
    // updated by AcTrMaterialManager.changeForeground before the next flush.
  }

  /** Drops GPU objects and queued placements. */
  dispose(): void {
    for (const objectId of [...this._highlightsByObjectId.keys()]) {
      this.clearHighlights(objectId)
    }
    if (this._root) {
      // Meshes may live under layer groups, not only under _root.
      const meshes = new Set<THREE.InstancedMesh>()
      for (const slots of this._slotsByObjectId.values()) {
        for (const slot of slots) {
          meshes.add(slot.mesh)
        }
      }
      for (const mesh of this._liveMeshes) {
        meshes.add(mesh)
      }
      this._root.traverse(obj => {
        const mesh = obj as THREE.InstancedMesh
        if (mesh.isInstancedMesh) {
          meshes.add(mesh)
        }
      })
      for (const mesh of meshes) {
        this.disposeLiveMesh(mesh)
      }
      this._root.removeFromParent()
      this._root = null
    }
    this.disposeCompareMaterials()
    this._buckets.clear()
    this._slotsByObjectId.clear()
    this._worldPickBoxByObjectId.clear()
    this._startHiddenObjectIds.clear()
    this._selectedIds.clear()
    this._hoveredIds.clear()
    this._liveMeshes.clear()
    this._originalMaterials.clear()
    this._placementCount = 0
    this._compareEnabled = false
  }

  /**
   * Builds or clears owned compare-tint clones and pushes them to live meshes.
   *
   * Previous clones are disposed only after drawables have been rebound so a
   * mid-frame render never samples a disposed material.
   */
  private syncCompareMaterials() {
    const previous = [...this._compareMaterials]
    this._compareMaterials.clear()

    for (const mesh of this._liveMeshes) {
      const original =
        this._originalMaterials.get(mesh) ?? (mesh.material as THREE.Material)
      if (!this._originalMaterials.has(mesh)) {
        this._originalMaterials.set(mesh, original)
      }
      if (!this._compareEnabled) {
        mesh.material = original
        continue
      }
      const tinted = AcTrMaterialUtil.cloneMaterial(original) as THREE.Material
      AcTrMaterialUtil.setMaterialColor(
        tinted,
        new THREE.Color(this._compareBaseColor)
      )
      this._compareMaterials.add(tinted)
      mesh.material = tinted
    }

    for (const material of previous) {
      material.dispose()
    }
  }

  private disposeCompareMaterials() {
    for (const material of this._compareMaterials) {
      material.dispose()
    }
    this._compareMaterials.clear()
  }

  /**
   * Converts local placements under `anchor` into world-space matrices.
   * Call after `anchor` is parented and `updateMatrixWorld` has run.
   *
   * Matrices are returned in float64: world translations on georeferenced
   * drawings exceed float32 precision, and {@link flush} needs the exact
   * values to rebase instance matrices around each bucket origin.
   */
  static bakeWorldMatrices(
    anchor: THREE.Object3D,
    placements: readonly MeshGlyphPlacement[]
  ): Array<{ geometry: THREE.BufferGeometry; matrixElements: Float64Array }> {
    anchor.updateMatrixWorld(true)
    const out: Array<{
      geometry: THREE.BufferGeometry
      matrixElements: Float64Array
    }> = []
    for (const placement of placements) {
      _matrix.fromArray(placement.matrixElements)
      _world.multiplyMatrices(anchor.matrixWorld, _matrix)
      out.push({
        geometry: placement.geometry,
        matrixElements: new Float64Array(_world.elements)
      })
    }
    return out
  }

  /**
   * Union of transformed unit-glyph AABBs in the space of `anchor.matrixWorld`
   * (typically entity-local after invert), for selection boxes.
   */
  static expandBoxFromPlacements(
    target: THREE.Box3,
    placements: readonly MeshGlyphPlacement[],
    anchorMatrixWorld?: THREE.Matrix4
  ): void {
    for (const placement of placements) {
      const geom = placement.geometry
      if (!geom.boundingBox) {
        geom.computeBoundingBox()
      }
      const local = geom.boundingBox
      if (!local || local.isEmpty()) {
        continue
      }
      _matrix.fromArray(placement.matrixElements)
      if (anchorMatrixWorld) {
        _world.multiplyMatrices(anchorMatrixWorld, _matrix)
        _box.copy(local).applyMatrix4(_world)
      } else {
        _box.copy(local).applyMatrix4(_matrix)
      }
      target.union(_box)
    }
  }

  /**
   * False for glyphs that keep a pick box but are not drawn: a hidden entity
   * scales its slots to 0, and an off or frozen layer hides the layer group
   * that holds the mesh. Only that group is checked: while a sheet is active,
   * the model layout group above it is hidden outside of viewport rendering,
   * even when a viewport shows the glyph.
   */
  private isSlotShown(slot: LiveSlot): boolean {
    return !slot.hiddenSaved && slot.mesh.parent?.visible !== false
  }

  private writeSlotVisible(slot: LiveSlot, visible: boolean): boolean {
    const attribute = slot.mesh.instanceMatrix
    const array = attribute.array as Float32Array
    const offset = slot.index * 16
    if (visible) {
      if (!slot.hiddenSaved) {
        return false
      }
      array.set(slot.hiddenSaved, offset)
      slot.hiddenSaved = undefined
      attribute.needsUpdate = true
      return true
    }
    if (slot.hiddenSaved) {
      return false
    }
    const saved = new Float32Array(16)
    saved.set(array.subarray(offset, offset + 16))
    slot.hiddenSaved = saved
    _hiddenMatrix.toArray(array, offset)
    attribute.needsUpdate = true
    return true
  }

  private syncHighlightForObject(objectId: string): void {
    this.clearHighlights(objectId)
    const selected = this._selectedIds.has(objectId)
    const hovered = this._hoveredIds.has(objectId)
    if (!selected && !hovered) {
      return
    }
    const slots = this._slotsByObjectId.get(objectId)
    if (!slots?.length) {
      return
    }
    const color = selected ? HIGHLIGHT_SELECT_COLOR : HIGHLIGHT_HOVER_COLOR
    const overlays: THREE.Object3D[] = []
    for (const slot of slots) {
      if (slot.hiddenSaved) {
        continue
      }
      // Clone geometry so a non-instanced overlay does not retire the shared
      // unit-glyph buffer used by InstancedMesh (same hazard as INSERT batches).
      const geometry = slot.mesh.geometry.clone()
      geometry.deleteAttribute(ACTR_DRAW_ORDER_KEY_ATTRIBUTE)
      const sourceMaterial = slot.mesh.material
      const material = AcTrMaterialUtil.cloneMaterial(
        sourceMaterial as THREE.Material | THREE.Material[]
      ) as THREE.Material
      AcTrMaterialUtil.setMaterialColor(material, color)
      const overlay = new THREE.Mesh(geometry, material)
      if (material && !Array.isArray(material)) {
        // Same on-top highlight contract as {@link AcTrSharedGeometryBatch}.
        material.depthTest = false
        material.depthWrite = false
      }
      const array = slot.mesh.instanceMatrix.array as Float32Array
      overlay.matrix.fromArray(array, slot.index * 16)
      overlay.matrixAutoUpdate = false
      overlay.frustumCulled = false
      overlay.renderOrder = 10000
      overlay.raycast = () => {}
      getSceneDrawableUserData(overlay).sharesTemplateGeometry = false
      const highlightUserData = getHighlightUserData(overlay)
      highlightUserData.transientHighlight = true
      highlightUserData.objectId = objectId
      // Instance matrices are origin-rebased at flush; parenting under the
      // InstancedMesh inherits the bucket origin on `mesh.position`.
      slot.mesh.add(overlay)
      overlays.push(overlay)
    }
    if (overlays.length > 0) {
      this._highlightsByObjectId.set(objectId, overlays)
    }
  }

  private clearHighlights(objectId: string): void {
    const overlays = this._highlightsByObjectId.get(objectId)
    if (!overlays) {
      return
    }
    for (const overlay of overlays) {
      overlay.removeFromParent()
      const mesh = overlay as THREE.Mesh
      mesh.geometry?.dispose()
      const material = mesh.material
      if (Array.isArray(material)) {
        for (const m of material) {
          m.dispose()
        }
      } else {
        material?.dispose()
      }
    }
    this._highlightsByObjectId.delete(objectId)
  }
}
