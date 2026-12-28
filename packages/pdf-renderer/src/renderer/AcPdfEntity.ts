import {
  AcGeBox2d,
  AcGeMatrix3d,
  AcGePoint3d,
  AcGiEntity
} from '@mlightcad/data-model'

import type { AcPdfContentWriter } from '../pdf/AcPdfContentWriter.js'
import { effectivePdfLayer } from '../pdf/AcPdfEffectiveLayer.js'
import type { AcPdfOcgManager } from '../pdf/AcPdfOcgManager.js'
import {
  type AcPdfInheritedLayerColors,
  acPdfRecolorInheritedOps
} from './AcPdfInheritedLayerColor.js'
import { AcPdfMatrixUtil } from './AcPdfMatrixUtil.js'
import type { AcPdfOp } from './AcPdfStyle.js'

export interface AcPdfPaintContext {
  writer: AcPdfContentWriter
  ocg?: AcPdfOcgManager
  insertLayer?: string
  /** Lookup used to resolve ByLayer colours of layer-0 block content. */
  inheritedLayerColors?: AcPdfInheritedLayerColors
  /** Layer whose colour the enclosing block passes to layer-0 content. */
  inheritedColorLayer?: string
  embedActualText?: boolean
  /**
   * When true, wrap drawables in `/Entity <<…>> BDC` markers. Defaults to
   * false — see {@link AcPdfExportOptions.embedEntityMarkedContent}.
   */
  embedEntityMarkedContent?: boolean
  formReuse?: boolean
  /**
   * Maps this node's local coordinates into the page user space (drawing
   * space, or that space translated by {@link drawingRebase}). Prefer baking
   * over PDF `cm` so INSERT placement does not depend on left-multiply
   * conjugation.
   */
  localToDrawing?: AcGeMatrix3d
  /**
   * Page-level translation from drawing space into the rebased user space
   * the page CTM expects. Clip rectangles are already in drawing space, so
   * they use this matrix alone — not the entity's own transform.
   */
  drawingRebase?: AcGeMatrix3d
  /**
   * Layer names frozen in the current paper-space viewport (VPLAYER). When
   * set, nodes whose effective layer is in this set are skipped for this
   * paint pass only — shared model-space trees are not mutated.
   */
  frozenLayers?: ReadonlySet<string>
  /**
   * Annotation scale factor for the active paper-space viewport. When set,
   * annotative drawables carrying `userData.annotationScale` are rescaled
   * (or skipped when unsupported and {@link annoAllVisible} is false).
   */
  annotationScaleFactor?: number
  /** When false, hide annotative objects that do not support the scale. */
  annoAllVisible?: boolean
}

/**
 * Drawable node produced by {@link AcPdfRenderer}.
 */
export class AcPdfEntity implements AcGiEntity {
  private _objectId = ''
  private _ownerId = ''
  private _layerName = ''
  private _visible = true
  private _userData: object = {}
  protected _box = new AcGeBox2d()
  private _matrix?: AcGeMatrix3d
  protected _basePoint?: AcGePoint3d
  private readonly _ops: AcPdfOp[] = []
  private readonly _children: AcPdfEntity[] = []
  private _drawOrder = 0
  private _entityType = ''
  private _insertName?: string
  private _actualText?: string
  /** When set, paint clips children/ops to this paper-space rectangle. */
  private _clipBox?: AcGeBox2d

  get box() {
    return this._box
  }
  set box(value: AcGeBox2d) {
    this._box.copy(value)
  }

  get drawOrder() {
    return this._drawOrder
  }
  set drawOrder(value: number) {
    this._drawOrder = value
  }

  get objectId() {
    return this._objectId
  }
  set objectId(value: string) {
    this._objectId = value
  }

  get ownerId() {
    return this._ownerId
  }
  set ownerId(value: string) {
    this._ownerId = value
  }

  get layerName() {
    return this._layerName
  }
  set layerName(value: string) {
    this._layerName = value
  }

  get entityType() {
    return this._entityType
  }
  set entityType(value: string) {
    this._entityType = value
  }

  get insertName() {
    return this._insertName
  }
  set insertName(value: string | undefined) {
    this._insertName = value
  }

  get actualText() {
    return this._actualText
  }
  set actualText(value: string | undefined) {
    this._actualText = value
  }

  get clipBox() {
    return this._clipBox
  }

  /**
   * Clips this node's paint to `box` and uses `box` as the page-framing
   * extents (paper-space viewport frame).
   */
  setClipBox(box: AcGeBox2d) {
    this._clipBox = box.clone()
    this._box.copy(box)
  }

  /**
   * Axis-aligned box used for PDF page framing.
   *
   * Keep-interior XCLIP (`userData.spatialClip`) masks paint to the clip
   * polygon, but {@link box} still unions the full unclipped INSERT geometry.
   * Framing must intersect with the clip AABB so MediaBox / CTM match the
   * visible region (otherwise adjacent sheet content inflates the page).
   *
   * Prefer {@link paintFramingBox} for MediaBox / Smart fit: maintained
   * {@link box} can be inflated by INSERT inverse/double-transform leftovers
   * while paint ops stay on the real drawing (matches canvas batch extents).
   */
  framingBox(): AcGeBox2d {
    return this.intersectFramingWithClips(this._box.clone())
  }

  /**
   * Framing box from world-space draw ops (what actually paints), not the
   * maintained {@link box} AABB.
   *
   * Canvas Zoom Extents uses batch vertex bounds; PDF Smart/Extents must use
   * the same idea. On drawings like 问题四, tens of thousands of entity
   * boxes span multi-km after bad INSERT matrix composition even though every
   * painted path sits on the survey sheet — framing from {@link box} then
   * shrinks the drawing into a corner of a huge blank page.
   *
   * RAY / XLINE display stubs (±1e6) are omitted here even when nested under
   * an untyped INSERT child — they still paint, but must not own MediaBox.
   *
   * Falls back to {@link framingBox} only when this subtree has no ops yet
   * (async mtext still empty). If every op was an unbounded stub, returns
   * empty instead of reintroducing the maintained AABB.
   *
   * Gaps-only linetypes emit no stroke ops, but their geometric box still
   * belongs in Extents — including when a sibling in the same INSERT paints.
   */
  paintFramingBox(): AcGeBox2d {
    const box = new AcGeBox2d()
    let sawOp = false
    this.forEachWorldOp((op, matrix) => {
      sawOp = true
      if (isUnboundedConstructionStrokeOp(op, matrix)) {
        return
      }
      expandBoxByLocalOp(box, op, matrix)
    })
    this.unionUnpaintedLeafFraming(box)
    if (box.isEmpty()) {
      return sawOp ? box : this.framingBox()
    }
    return this.intersectFramingWithClips(box)
  }

  /**
   * Unions framing boxes of visible leaves that kept geometry but emitted no
   * draw ops (gaps-only linetypes). Leaves that did paint already contributed
   * through {@link forEachWorldOp}; INSERT parents stay on paint bounds so an
   * inflated maintained AABB cannot own MediaBox.
   */
  private unionUnpaintedLeafFraming(box: AcGeBox2d): void {
    if (!this._visible) {
      return
    }
    if (this._ops.length === 0 && this._children.length === 0) {
      const leaf = this.framingBox()
      if (!leaf.isEmpty()) {
        box.union(leaf)
      }
      return
    }
    for (const child of this._children) {
      child.unionUnpaintedLeafFraming(box)
    }
  }

  /**
   * World-space AABB of a keep-interior XCLIP window, if this node has one.
   *
   * PDF Smart uses this as the coverage test when dropping leaf candidates
   * that sit inside the clip (Zoom `allForSmartExtents` root-only). Framing
   * itself still comes from {@link paintFramingBox} (paint ∩ clip).
   */
  keepInteriorClipWorldBox(): AcGeBox2d | undefined {
    return this.spatialClipWorldBox()
  }

  /**
   * Intersects a drawing-space box with keep-interior XCLIP and/or the
   * axis-aligned {@link clipBox} (paper viewport frame) when present.
   */
  private intersectFramingWithClips(box: AcGeBox2d): AcGeBox2d {
    let out = this.intersectWithAxisAlignedClip(box, this.spatialClipWorldBox())
    out = this.intersectWithAxisAlignedClip(out, this._clipBox)
    return out
  }

  /** World-space AABB of keep-interior `userData.spatialClip`, if any. */
  private spatialClipWorldBox(): AcGeBox2d | undefined {
    const spatialClip = readSpatialClipUserData(this._userData)
    if (!spatialClip || spatialClip.inverted) {
      return undefined
    }
    const clipBox = new AcGeBox2d()
    for (const p of spatialClip.points) {
      const local = { x: p.x, y: p.y, z: p.z ?? 0 }
      const pt = this._matrix
        ? AcPdfMatrixUtil.transformPoint(this._matrix, local)
        : { x: local.x, y: local.y }
      clipBox.expandByPoint(pt)
    }
    return clipBox.isEmpty() ? undefined : clipBox
  }

  private intersectWithAxisAlignedClip(
    box: AcGeBox2d,
    clip: AcGeBox2d | undefined
  ): AcGeBox2d {
    if (!clip || clip.isEmpty() || box.isEmpty()) {
      return box
    }
    const minX = Math.max(box.min.x, clip.min.x)
    const minY = Math.max(box.min.y, clip.min.y)
    const maxX = Math.min(box.max.x, clip.max.x)
    const maxY = Math.min(box.max.y, clip.max.y)
    if (minX > maxX || minY > maxY) {
      return clip.clone()
    }
    const out = box.clone()
    out.min.set(minX, minY)
    out.max.set(maxX, maxY)
    return out
  }

  get visible() {
    return this._visible
  }
  set visible(value: boolean) {
    this._visible = value
  }

  get userData(): object {
    return this._userData
  }
  set userData(value: object) {
    this._userData = value
  }

  get childCount() {
    return this._children.length
  }

  /** Returns the child at `index`, or `undefined` when out of range. */
  childAt(index: number): AcPdfEntity | undefined {
    return this._children[index]
  }

  addOp(op: AcPdfOp) {
    this._ops.push(op)
  }

  /**
   * Walks this node and descendants, invoking `visitor` for each draw op.
   */
  forEachOp(visitor: (op: AcPdfOp) => void) {
    for (const op of this._ops) {
      visitor(op)
    }
    for (const child of this._children) {
      child.forEachOp(visitor)
    }
  }

  /**
   * Like {@link forEachOp}, but applies this node's INSERT/CTM matrix so
   * points are in the same drawing space as {@link box} after applyMatrix.
   */
  forEachWorldOp(
    visitor: (op: AcPdfOp, matrix?: AcGeMatrix3d) => void,
    parentMatrix?: AcGeMatrix3d
  ) {
    const matrix = this._matrix
      ? parentMatrix
        ? parentMatrix.clone().multiply(this._matrix)
        : this._matrix
      : parentMatrix
    for (const op of this._ops) {
      visitor(op, matrix)
    }
    for (const child of this._children) {
      child.forEachWorldOp(visitor, matrix)
    }
  }

  /**
   * Paints this node and its children into a PDF content stream.
   */
  paint(writerOrCtx: AcPdfContentWriter | AcPdfPaintContext) {
    const ctx: AcPdfPaintContext =
      'drawOp' in writerOrCtx ? { writer: writerOrCtx } : writerOrCtx
    const writer = ctx.writer
    if (!this._visible) {
      return
    }
    const isInsert = !!this._insertName || this._entityType === 'INSERT'
    const layer = effectivePdfLayer(this._layerName, ctx.insertLayer)
    // VPLAYER: skip this node (and INSERT children) when its effective layer
    // is frozen in the active paper viewport. Checking at the INSERT node
    // also hides cross-layer block fragments, matching AutoCAD.
    if (ctx.frozenLayers?.has(layer)) {
      return
    }
    const annotationAdjust = resolveAnnotationScaleAdjust(
      this._userData,
      ctx.annotationScaleFactor,
      ctx.annoAllVisible
    )
    if (annotationAdjust === 'hide') {
      return
    }
    const ocgName = ctx.ocg?.ensure(layer).resourceName
    if (ocgName) {
      writer.beginOcg(ocgName)
    }
    const embedEntity =
      ctx.embedEntityMarkedContent === true && (!!this._objectId || isInsert)
    if (embedEntity) {
      writer.beginEntity({
        handle: this._objectId || undefined,
        type: isInsert ? 'INSERT' : this._entityType || undefined,
        name: this._insertName,
        layer
      })
    }
    const text =
      ctx.embedActualText !== false ? this._actualText?.trim() : undefined
    if (text) {
      writer.beginActualText(text)
    }

    let entityMatrix = this._matrix
    if (typeof annotationAdjust === 'number' && annotationAdjust !== 1) {
      const scale = new AcGeMatrix3d().makeScale(
        annotationAdjust,
        annotationAdjust,
        1
      )
      entityMatrix = entityMatrix ? entityMatrix.clone().multiply(scale) : scale
    }
    const localToDrawing = entityMatrix
      ? composeCtm(ctx.localToDrawing, entityMatrix)
      : ctx.localToDrawing

    // Form reuse is disabled: Form XObjects + page CTM conjugation proved
    // brittle across viewers; baking into drawing space is deterministic.
    const paintedAsForm = false

    if (!paintedAsForm) {
      // Paper-space viewport clip (axis-aligned) and/or INSERT XCLIP polygon.
      // spatialClip points are block-local — same space as child geometry —
      // so they map through this node's localToDrawing (includes INSERT CTM).
      const spatialClip = readSpatialClipUserData(this._userData)
      const hasClip = !!this._clipBox || !!spatialClip
      if (hasClip) {
        writer.save()
        if (this._clipBox) {
          writer.clipRect(
            ctx.drawingRebase
              ? AcPdfMatrixUtil.mapRect(this._clipBox, ctx.drawingRebase)
              : this._clipBox
          )
        }
        if (spatialClip) {
          const clipPoints = spatialClip.points.map(p => {
            const local = { x: p.x, y: p.y, z: p.z ?? 0 }
            return localToDrawing
              ? AcPdfMatrixUtil.transformPoint(localToDrawing, local)
              : { x: local.x, y: local.y }
          })
          writer.clipPolygon(clipPoints, { inverted: spatialClip.inverted })
        }
      }
      const layerColors = ctx.inheritedLayerColors
      if (this._ops.length > 0) {
        let ops = this._ops
        if (layerColors && ctx.inheritedColorLayer) {
          const inherited = layerColors.layerColor(ctx.inheritedColorLayer)
          if (inherited) {
            ops = acPdfRecolorInheritedOps(
              ops,
              inherited,
              layerColors.layerBackgroundColor(ctx.inheritedColorLayer)
            )
          }
        }
        writer.drawOps(
          ops,
          localToDrawing
            ? op => transformOpByMatrix(op, localToDrawing)
            : undefined,
          localToDrawing
        )
      }
      let inheritedColorLayer = ctx.inheritedColorLayer
      // Nested block references are not tagged as INSERTs by the collector,
      // so identify them through the database. The nearest non-zero layer wins.
      if (
        layerColors &&
        this._children.length > 0 &&
        this._layerName &&
        this._layerName !== '0' &&
        (isInsert ||
          (this._userData as { blockCacheKey?: string }).blockCacheKey !==
            undefined ||
          (!!this._objectId && layerColors.isBlock(this._objectId)))
      ) {
        inheritedColorLayer = this._layerName
      }
      const childCtx: AcPdfPaintContext = {
        ...ctx,
        insertLayer: isInsert ? layer : ctx.insertLayer,
        inheritedColorLayer,
        localToDrawing
      }
      for (const child of acPdfChildrenInDrawOrder(this._children)) {
        child.paint(childCtx)
      }
      if (hasClip) {
        writer.restore()
      }
    }

    if (text) {
      writer.endMarked()
    }
    if (embedEntity) {
      writer.endMarked()
    }
    if (ocgName) {
      writer.endMarked()
    }
  }

  applyMatrix(matrix: AcGeMatrix3d) {
    if (!this._matrix) {
      this._matrix = matrix.clone()
    } else {
      this._matrix = matrix.clone().multiply(this._matrix)
    }
    this.transformBoxesRecursive(matrix)
  }

  /**
   * Maps this node's local geometry box through its own CTM into parent space.
   *
   * Used when text glyphs are filled asynchronously after the INSERT's inverse
   * (or a pre-applied position translation) is already on `_matrix`. Fresh
   * local boxes must be rebased once so framing matches paint.
   */
  rebaseLocalBoxThroughMatrix() {
    if (!this._matrix || this._box.isEmpty()) {
      return
    }
    AcPdfMatrixUtil.transformBox(this._box, this._matrix)
  }

  private transformBoxesRecursive(matrix: AcGeMatrix3d) {
    AcPdfMatrixUtil.transformBox(this._box, matrix)
    for (const child of this._children) {
      child.transformBoxesRecursive(matrix)
    }
  }

  recomputeBoundingBox() {
    // Bounding boxes are maintained during draw and applyMatrix.
  }

  highlight() {
    // Export renderer: no interactive highlight.
  }

  unhighlight() {
    // Export renderer: no interactive highlight.
  }

  addChild(entity: AcGiEntity) {
    if (entity instanceof AcPdfEntity) {
      this._children.push(entity)
      this._box.union(entity.box)
    }
  }

  /**
   * Clones this node (used by `AcDbRenderingCache` to stamp INSERT instances).
   *
   * Shares draw ops with the source by default: ops are treated as immutable
   * across the whole pipeline (paint bakes transformed copies via
   * `transformOpByMatrix`, boxes are per-entity), so sharing turns per-INSERT
   * cloning from O(points) deep copies into O(ops) reference copies — the
   * dominant memory multiplier on INSERT-heavy drawings.
   */
  fastDeepClone(shareGeometry: boolean = true): AcPdfEntity {
    const cloned = new AcPdfEntity()
    cloned._objectId = this._objectId
    cloned._ownerId = this._ownerId
    cloned._layerName = this._layerName
    cloned._visible = this._visible
    // Data-model writes per-INSERT data (XCLIP boundary, annotation scale) onto
    // the clone, so it must not share the object with the template.
    cloned._userData = { ...this._userData }
    cloned._drawOrder = this._drawOrder
    cloned._entityType = this._entityType
    cloned._insertName = this._insertName
    cloned._actualText = this._actualText
    cloned._box.copy(this._box)
    if (this._clipBox) {
      cloned._clipBox = this._clipBox.clone()
    }
    if (this._matrix) {
      cloned._matrix = this._matrix.clone()
    }
    if (this._basePoint) {
      cloned._basePoint = this._basePoint.clone()
    }
    for (const op of this._ops) {
      cloned._ops.push(shareGeometry ? op : cloneOp(op))
    }
    for (const child of this._children) {
      cloned._children.push(child.fastDeepClone(shareGeometry))
    }
    return cloned
  }
}

/**
 * Stable sort of drawables by `drawOrder`, preserving insertion order on ties.
 *
 * Used for page roots and for children inside an INSERT so a hatch fill stays
 * under later linework of the same block without moving the block itself.
 */
export function acPdfSortEntitiesByDrawOrder(
  entities: readonly AcPdfEntity[]
): AcPdfEntity[] {
  if (entities.length < 2) {
    return entities.slice()
  }
  let ordered = true
  for (let i = 1; i < entities.length; i++) {
    if (entities[i]!.drawOrder < entities[i - 1]!.drawOrder) {
      ordered = false
      break
    }
  }
  if (ordered) {
    return entities.slice()
  }
  return entities
    .map((entity, index) => ({ entity, index }))
    .sort((a, b) => {
      const order = a.entity.drawOrder - b.entity.drawOrder
      return order !== 0 ? order : a.index - b.index
    })
    .map(item => item.entity)
}

function acPdfChildrenInDrawOrder(
  children: readonly AcPdfEntity[]
): readonly AcPdfEntity[] {
  return children.length < 2 ? children : acPdfSortEntitiesByDrawOrder(children)
}

function cloneOp(op: AcPdfOp): AcPdfOp {
  if (op.kind === 'stroke') {
    return {
      kind: 'stroke',
      points: op.points.slice(),
      closed: op.closed,
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  if (op.kind === 'fill') {
    return {
      kind: 'fill',
      loops: op.loops.map(loop => loop.slice()),
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  if (op.kind === 'triangles') {
    // Flat buffers are immutable; share them even on deep clones.
    return {
      kind: 'triangles',
      data: op.data,
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  if (op.kind === 'polylines') {
    return {
      kind: 'polylines',
      data: op.data,
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  if (op.kind === 'circle') {
    return {
      kind: 'circle',
      x: op.x,
      y: op.y,
      r: op.r,
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  if (op.kind === 'text') {
    return {
      ...op,
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  if (op.kind === 'gradient') {
    return {
      kind: 'gradient',
      loops: op.loops.map(loop => loop.slice()),
      shadingType: op.shadingType,
      coords: [...op.coords],
      c0: { ...op.c0 },
      c1: { ...op.c1 },
      strips: op.strips?.map(s => ({
        rgb: { ...s.rgb },
        points: s.points.slice()
      })),
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  return {
    kind: 'image',
    bytes: op.bytes,
    format: op.format,
    x: op.x,
    y: op.y,
    width: op.width,
    height: op.height
  }
}

/**
 * Maps draw-op geometry by an affine matrix (drawing-space bake).
 */
function affineScale2d(matrix: AcGeMatrix3d): number {
  const el = matrix.elements
  const sx = Math.hypot(el[0], el[1])
  const sy = Math.hypot(el[4], el[5])
  const scale = (sx + sy) / 2
  return Number.isFinite(scale) && scale > 0 ? scale : 1
}

function transformOpByMatrix(op: AcPdfOp, matrix: AcGeMatrix3d): AcPdfOp {
  const scale = affineScale2d(matrix)
  if (op.kind === 'stroke') {
    // Absolute millimetre lineweights are paper widths — AutoCAD does not
    // scale them with INSERT / viewport affine transforms.
    const lineWidth = op.style.absoluteMm
      ? op.style.lineWidth
      : op.style.lineWidth * scale
    return {
      ...op,
      points: AcPdfMatrixUtil.transformCoords2d(matrix, op.points),
      style: {
        ...op.style,
        rgb: { ...op.style.rgb },
        lineWidth,
        dashArray: op.style.dashArray?.map(d => d * scale),
        dashPhase: op.style.dashPhase && op.style.dashPhase * scale
      }
    }
  }
  if (op.kind === 'fill') {
    return {
      ...op,
      loops: op.loops.map(loop =>
        AcPdfMatrixUtil.transformCoords2d(matrix, loop)
      ),
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  if (op.kind === 'triangles') {
    // Numeric bake keeps the shared float32 buffer untouched; callers that
    // care about allocation use the writer's Form XObject path instead.
    return { ...op, data: transformFlatPoints(op.data, matrix) }
  }
  if (op.kind === 'polylines') {
    const lineWidth = op.style.absoluteMm
      ? op.style.lineWidth
      : op.style.lineWidth * scale
    return {
      ...op,
      data: transformFlatPolylines(op.data, matrix),
      style: { ...op.style, lineWidth }
    }
  }
  const map = (p: { x: number; y: number }) =>
    AcPdfMatrixUtil.transformPoint(matrix, { x: p.x, y: p.y, z: 0 })
  if (op.kind === 'circle') {
    const c = map({ x: op.x, y: op.y })
    const edge = map({ x: op.x + op.r, y: op.y })
    const r = Math.hypot(edge.x - c.x, edge.y - c.y)
    return {
      ...op,
      x: c.x,
      y: c.y,
      r,
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  if (op.kind === 'text') {
    return transformTextOp(op, map)
  }
  if (op.kind === 'gradient') {
    const mapCoord = (x: number, y: number) => {
      const p = map({ x, y })
      return { x: p.x, y: p.y }
    }
    let coords = [...op.coords]
    if (op.shadingType === 2 && coords.length >= 4) {
      const a = mapCoord(coords[0], coords[1])
      const b = mapCoord(coords[2], coords[3])
      coords = [a.x, a.y, b.x, b.y]
    } else if (op.shadingType === 3 && coords.length >= 6) {
      const c0 = mapCoord(coords[0], coords[1])
      const c1 = mapCoord(coords[3], coords[4])
      const edge = mapCoord(coords[0] + coords[2], coords[1])
      const edge2 = mapCoord(coords[3] + coords[5], coords[4])
      const r0 = Math.hypot(edge.x - c0.x, edge.y - c0.y)
      const r1 = Math.hypot(edge2.x - c1.x, edge2.y - c1.y)
      coords = [c0.x, c0.y, r0, c1.x, c1.y, r1]
    }
    return {
      ...op,
      loops: op.loops.map(loop =>
        AcPdfMatrixUtil.transformCoords2d(matrix, loop)
      ),
      coords,
      strips: op.strips?.map(s => ({
        rgb: { ...s.rgb },
        points: AcPdfMatrixUtil.transformCoords2d(matrix, s.points)
      })),
      style: { ...op.style, rgb: { ...op.style.rgb } }
    }
  }
  const p0 = map({ x: op.x, y: op.y })
  const p1 = map({ x: op.x + op.width, y: op.y + op.height })
  return {
    ...op,
    x: Math.min(p0.x, p1.x),
    y: Math.min(p0.y, p1.y),
    width: Math.abs(p1.x - p0.x),
    height: Math.abs(p1.y - p0.y)
  }
}

function composeCtm(
  parent: AcGeMatrix3d | undefined,
  local: AcGeMatrix3d
): AcGeMatrix3d {
  return parent ? parent.clone().multiply(local) : local.clone()
}

/**
 * XCLIP payload written by data-model onto INSERT groups (`userData.spatialClip`).
 * Points are block-local (pre-INSERT transform), matching the viewer contract.
 */
function readSpatialClipUserData(userData: object):
  | {
      points: Array<{ x: number; y: number; z?: number }>
      inverted?: boolean
    }
  | undefined {
  const clip = (
    userData as {
      spatialClip?: {
        points?: Array<{ x: number; y: number; z?: number }>
        inverted?: boolean
      }
    }
  ).spatialClip
  if (!clip?.points || clip.points.length < 3) {
    return undefined
  }
  return {
    points: clip.points,
    inverted: clip.inverted === true
  }
}

/**
 * Resolves how an annotative drawable should adjust for the viewport's
 * annotation scale. Returns `'hide'`, a positive scale ratio, or `undefined`
 * when no adjustment applies.
 */
function resolveAnnotationScaleAdjust(
  userData: object,
  annotationScaleFactor: number | undefined,
  annoAllVisible: boolean | undefined
): 'hide' | number | undefined {
  if (!(annotationScaleFactor != null && annotationScaleFactor > 0)) {
    return undefined
  }
  const info = (
    userData as {
      annotationScale?: {
        drawnScaleFactor?: number
        supportedScaleFactors?: number[]
      }
    }
  ).annotationScale
  if (!info || !(info.drawnScaleFactor != null && info.drawnScaleFactor > 0)) {
    return undefined
  }
  const supported = Array.isArray(info.supportedScaleFactors)
    ? info.supportedScaleFactors
    : []
  const matches = supported.some(
    factor => Math.abs(factor - annotationScaleFactor) < 1e-9
  )
  if (!matches) {
    return annoAllVisible === false ? 'hide' : undefined
  }
  return annotationScaleFactor / info.drawnScaleFactor
}

/**
 * Bakes an affine matrix into a text op.
 *
 * The baseline origin maps directly; the glyph frame's advance (`u`) and up
 * (`v`) directions are transformed to derive the new rotation, font size and
 * width factor — so INSERT block transforms (translate/rotate/scale/mirror)
 * keep text glued to its geometry. A transform with negative determinant
 * (mirror) flips the frame's handedness: the op keeps `flipX` enabled (or
 * gains it) so glyphs render mirrored instead of collapsing into a 180°
 * baseline turn with absorbed width factor.
 */
function transformTextOp(
  op: Extract<AcPdfOp, { kind: 'text' }>,
  map: (p: { x: number; y: number }) => { x: number; y: number }
): Extract<AcPdfOp, { kind: 'text' }> {
  const origin = map({ x: op.x, y: op.y })
  const rad = (op.angleDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  // Advance direction (`u`): negated for flipped ops (glyph x-axis reversed);
  // the up direction (`v`) is the unflipped perpendicular in both cases.
  const ux = op.flipX === true ? -cos : cos
  const uy = op.flipX === true ? -sin : sin
  const dir = map({ x: op.x + ux, y: op.y + uy })
  const perp = map({ x: op.x - sin, y: op.y + cos })
  const du = { x: dir.x - origin.x, y: dir.y - origin.y }
  const dv = { x: perp.x - origin.x, y: perp.y - origin.y }
  const su = Math.hypot(du.x, du.y)
  const sv = Math.hypot(dv.x, dv.y)
  const fallback: Extract<AcPdfOp, { kind: 'text' }> = {
    ...op,
    x: origin.x,
    y: origin.y,
    style: { ...op.style, rgb: { ...op.style.rgb } }
  }
  if (!(su > 0) || !(sv > 0)) {
    // Degenerate transform (zero scale): keep orientation, move the origin.
    return fallback
  }
  // Cross product sign = transformed frame handedness.
  const cross = du.x * dv.y - du.y * dv.x
  const flipX = cross < 0
  const angleRad = flipX ? Math.atan2(-du.y, -du.x) : Math.atan2(du.y, du.x)
  return {
    ...fallback,
    flipX,
    angleDeg: (angleRad * 180) / Math.PI,
    size: op.size * sv,
    hScale: Math.abs(op.hScale * (su / sv))
  }
}

/**
 * AutoCAD display length for RAY (base → base+1e6·dir) and half of XLINE
 * (±1e6·dir → total 2e6). Nested anonymous-block children often lose their
 * Ray/Xline entityType, so framing matches on this length instead of type.
 */
const RAY_DISPLAY_STUB_LENGTH = 1e6
const XLINE_DISPLAY_STUB_LENGTH = 2e6
/**
 * Relative slack on stub length (DWG float / composed INSERT matrix drift).
 * Absolute floor keeps exact 1e6 fixtures tight; relative covers ~0.01% error.
 */
const DISPLAY_STUB_LENGTH_TOLERANCE_REL = 1e-4
const DISPLAY_STUB_LENGTH_TOLERANCE_ABS = 1

function isDisplayStubLength(len: number): boolean {
  if (!Number.isFinite(len) || len <= 0) {
    return false
  }
  const near = (expected: number) =>
    Math.abs(len - expected) <=
    Math.max(
      DISPLAY_STUB_LENGTH_TOLERANCE_ABS,
      expected * DISPLAY_STUB_LENGTH_TOLERANCE_REL
    )
  return near(RAY_DISPLAY_STUB_LENGTH) || near(XLINE_DISPLAY_STUB_LENGTH)
}

/**
 * True when a stroke is a RAY / XLINE display stub (including nested
 * untyped INSERT children). Match entity-local length (±1e6) so scaled
 * INSERTs still classify correctly; also accept world length for ops that
 * were already baked into drawing space. Exact-length match — not merely
 * “long” — so large survey lines and XCLIP diagonals still frame.
 */
function isUnboundedConstructionStrokeOp(
  op: AcPdfOp,
  matrix?: AcGeMatrix3d
): boolean {
  // Flat XY pairs: a two-point stroke is exactly four numbers.
  if (op.kind !== 'stroke' || op.points.length !== 4) {
    return false
  }
  const x0 = op.points[0]!
  const y0 = op.points[1]!
  const x1 = op.points[2]!
  const y1 = op.points[3]!
  if (
    !Number.isFinite(x0) ||
    !Number.isFinite(y0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(y1)
  ) {
    return false
  }
  // Prefer local length: block children keep ±1e6 before INSERT scale.
  if (isDisplayStubLength(Math.hypot(x1 - x0, y1 - y0))) {
    return true
  }
  if (!matrix) {
    return false
  }
  const a = AcPdfMatrixUtil.transformPoint(matrix, { x: x0, y: y0, z: 0 })
  const b = AcPdfMatrixUtil.transformPoint(matrix, { x: x1, y: y1, z: 0 })
  if (
    !Number.isFinite(a.x) ||
    !Number.isFinite(a.y) ||
    !Number.isFinite(b.x) ||
    !Number.isFinite(b.y)
  ) {
    return false
  }
  return isDisplayStubLength(Math.hypot(b.x - a.x, b.y - a.y))
}

/**
 * Expands `box` by one entity-local draw op, optionally mapped to world.
 * Used by {@link AcPdfEntity.paintFramingBox} so page fit matches paint.
 */
function expandBoxByLocalOp(
  box: AcGeBox2d,
  op: AcPdfOp,
  matrix?: AcGeMatrix3d
): void {
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return
    }
    if (matrix) {
      const p = AcPdfMatrixUtil.transformPoint(matrix, { x, y, z: 0 })
      AcPdfMatrixUtil.expandBoxByXY(box, p.x, p.y)
    } else {
      AcPdfMatrixUtil.expandBoxByXY(box, x, y)
    }
  }
  const addFlat = (coords: readonly number[]) => {
    for (let i = 0; i + 1 < coords.length; i += 2) {
      add(coords[i], coords[i + 1])
    }
  }
  if (op.kind === 'stroke') {
    addFlat(op.points)
    return
  }
  if (op.kind === 'fill' || op.kind === 'gradient') {
    for (const loop of op.loops) {
      addFlat(loop)
    }
    if (op.kind === 'gradient' && op.strips) {
      for (const strip of op.strips) {
        addFlat(strip.points)
      }
    }
    return
  }
  if (op.kind === 'circle') {
    add(op.x - op.r, op.y - op.r)
    add(op.x + op.r, op.y + op.r)
    return
  }
  if (op.kind === 'image') {
    // All four corners: under rotation/shear two opposite corners under-bound.
    add(op.x, op.y)
    add(op.x + op.width, op.y)
    add(op.x + op.width, op.y + op.height)
    add(op.x, op.y + op.height)
    return
  }
  if (op.kind === 'triangles') {
    for (let i = 0; i + 1 < op.data.length; i += 2) {
      add(op.data[i]!, op.data[i + 1]!)
    }
    return
  }
  if (op.kind === 'polylines') {
    let i = 0
    const data = op.data
    while (i < data.length) {
      const n = data[i]!
      if (!(n >= 2) || i + 1 + n * 2 > data.length) {
        break
      }
      i++
      for (let k = 0; k < n; k++) {
        add(data[i]!, data[i + 1]!)
        i += 2
      }
    }
    return
  }
  if (op.kind === 'text') {
    // Baseline + em-box corners; enough for framing without font metrics.
    const w = Math.max(
      op.size * Math.max(op.text.length, 1) * op.hScale,
      op.size
    )
    const h = op.size
    add(op.x, op.y)
    add(op.x + w, op.y + h)
    add(op.x, op.y + h)
    add(op.x + w, op.y)
  }
}

/** Bakes an affine matrix into a flat `[x, y, ...]` coordinate buffer. */
function transformFlatPoints(
  data: Float32Array,
  matrix: AcGeMatrix3d
): Float32Array {
  const out = new Float32Array(data.length)
  for (let i = 0; i + 1 < data.length; i += 2) {
    const p = AcPdfMatrixUtil.transformPoint(matrix, {
      x: data[i],
      y: data[i + 1],
      z: 0
    })
    out[i] = p.x
    out[i + 1] = p.y
  }
  return out
}

/**
 * Bakes an affine matrix into a flat polyline buffer, preserving the
 * vertex-count prefixes (`[n, x, y, ..., n, ...]`).
 */
function transformFlatPolylines(
  data: Float32Array,
  matrix: AcGeMatrix3d
): Float32Array {
  const out = new Float32Array(data.length)
  let i = 0
  while (i < data.length) {
    const n = data[i]
    if (!(n >= 2) || i + 1 + n * 2 > data.length) {
      // Malformed tail: copy verbatim.
      for (; i < data.length; i++) {
        out[i] = data[i]
      }
      break
    }
    out[i] = n
    i++
    for (let k = 0; k < n; k++) {
      const p = AcPdfMatrixUtil.transformPoint(matrix, {
        x: data[i],
        y: data[i + 1],
        z: 0
      })
      out[i] = p.x
      out[i + 1] = p.y
      i += 2
    }
  }
  return out
}
