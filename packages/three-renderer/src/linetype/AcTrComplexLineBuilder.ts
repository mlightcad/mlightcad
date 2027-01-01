import {
  AcGePoint3dLike,
  AcGiMTextAttachmentPoint,
  AcGiMTextData,
  AcGiShapeData,
  AcGiSubEntityTraits,
  AcGiTextStyle
} from '@mlightcad/data-model'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { AcTrEntity } from '../object/AcTrEntity.js'
import {
  type AcTrGlyphClip,
  AcTrGlyphEntity
} from '../object/AcTrGlyphEntity.js'
import { AcTrMText } from '../object/AcTrMText.js'
import { AcTrShape } from '../object/AcTrShape.js'
import { AcTrMTextRenderer } from '../renderer/AcTrMTextRenderer.js'
import { AcTrRenderContext } from '../renderer/AcTrRenderContext.js'
import {
  AcTrBufferGeometryUtil,
  actrStampGeometryVertexColors,
  getSceneDrawableUserData
} from '../util/index.js'
import {
  AcTrLineWalkPlacement,
  isComplexLineType,
  isComplexShapeElement,
  isComplexTextElement,
  walkLineType
} from './AcTrLineTypeWalker.js'

const EMPTY_TEXT_STYLE: AcGiTextStyle = {
  name: '',
  standardFlag: 0,
  fixedTextHeight: 0,
  widthFactor: 1,
  obliqueAngle: 0,
  textGenerationFlag: 0,
  lastHeight: 0,
  font: '',
  bigFont: '',
  extendedFont: ''
}

/**
 * LibreDWG's JS dash binding often returns a single space for complex TEXT
 * elements while DXF group 9 / the linetype description still carry the label
 * (e.g. `6" VCP C700`). Prefer the pattern text when non-blank; otherwise take
 * the first description segment before the repeating ` - ` preview separator.
 */
export function resolveLinetypeEmbeddedText(
  elementText: string | undefined,
  description: string | undefined
): string {
  const raw = elementText ?? ''
  if (raw.trim().length > 0) {
    return raw
  }
  const desc = (description ?? '').trim()
  if (!desc) {
    return raw
  }
  const first = desc.split(/\s+-\s+/)[0]?.trim()
  return first || raw
}

/**
 * Effective linetype scale matching {@link AcTrLineMaterialManager}.
 */
export function resolveLineTypeScale(
  traits: AcGiSubEntityTraits,
  context: AcTrRenderContext
): number {
  const options = context.styleManager.options
  return (
    (options.ltscale || 1) * (options.celtscale || 1) * traits.lineTypeScale
  )
}

/**
 * Max pattern cycles to expand into strokes/glyphs. Beyond this, fall back to
 * the GPU dash shader (pre-#651 behaviour). FENCELINE1 at LTSCALE 0.01 on a
 * multi-kilometre fence otherwise creates 100k+ shape placements and freezes
 * the main thread during open.
 *
 * The fallback omits TEXT/SHAPE glyphs. The dash shader also skips those
 * elements when computing cycle length, so remaining dashes are denser than
 * AutoCAD's full pattern. That is an intentional open-time tradeoff.
 */
export const MAX_COMPLEX_LINETYPE_CYCLES = 4096

/**
 * Estimates how many pattern repeats {@link walkLineType} would emit for the
 * given polyline and scaled pattern.
 */
export function estimateComplexLineTypeCycles(
  points: AcGePoint3dLike[],
  pattern: NonNullable<AcGiSubEntityTraits['lineType']['pattern']>,
  scale: number
): number {
  if (points.length < 2 || pattern.length === 0 || !(scale > 0)) {
    return 0
  }
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(
      points[i].x - points[i - 1].x,
      points[i].y - points[i - 1].y
    )
  }
  if (!(total > 0)) {
    return 0
  }
  let cycle = 0
  for (const el of pattern) {
    // Zero-length AutoCAD dots consume no along-line distance (same as the
    // line-pattern shader / hatch #728). Inflating them to 0.5 skewed cycle
    // density for DOT*/DIVIDE* complex layouts.
    cycle += Math.abs(el.elementLength) * scale
  }
  if (!(cycle > 0)) {
    return 0
  }
  return total / cycle
}

function resolveTextStyleForElement(
  placement: AcTrLineWalkPlacement,
  context: AcTrRenderContext
): AcGiTextStyle {
  const database = context.database
  const styleObjectId = placement.element.styleObjectId
  if (database && styleObjectId) {
    const record = database.openObjectForRead(styleObjectId) as
      | { textStyle?: AcGiTextStyle }
      | undefined
    if (record?.textStyle) {
      return { ...record.textStyle }
    }
  }

  const styleName = placement.element.style?.trim()
  if (database && styleName) {
    const record = database.tables.textStyleTable.getAt(styleName) as
      | { textStyle?: AcGiTextStyle }
      | undefined
    if (record?.textStyle) {
      return { ...record.textStyle }
    }
  }

  if (database) {
    const standard = database.tables.textStyleTable.getAt('Standard') as
      | { textStyle?: AcGiTextStyle }
      | undefined
    if (standard?.textStyle) {
      return { ...standard.textStyle }
    }
  }

  return { ...EMPTY_TEXT_STYLE }
}

function createPlacementGlyph(
  placement: AcTrLineWalkPlacement,
  traits: AcGiSubEntityTraits,
  context: AcTrRenderContext,
  lineTypeScale: number
): AcTrGlyphEntity | null {
  const flag = placement.element.elementTypeFlag
  const size = Math.max((placement.element.scale ?? 0.1) * lineTypeScale, 1e-6)
  const style = resolveTextStyleForElement(placement, context)

  if (isComplexTextElement(flag)) {
    const text = resolveLinetypeEmbeddedText(
      placement.element.text,
      traits.lineType.description
    )
    if (text.trim().length > 0) {
      // Glyph mesh is built at the local origin; WCS placement lives on the
      // Object3D so identical labels can share one mtext-renderer pass and
      // still land on every cycle (see asyncComplexLineTypeGlyphs).
      const mtext: AcGiMTextData = {
        text,
        height: size,
        width: 0,
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        attachmentPoint: AcGiMTextAttachmentPoint.MiddleCenter,
        widthFactor: style.widthFactor || 1
      }
      const glyph = new AcTrMText(mtext, traits, style, context, true)
      glyph.position.set(placement.x, placement.y, placement.z)
      glyph.rotation.z = placement.angle
      return glyph
    }
    // Blank TEXT after description fallback — do not invent a shape.
    return null
  }

  if (isComplexShapeElement(flag)) {
    const shape: AcGiShapeData = {
      name: placement.element.shapeName,
      shapeNumber: placement.element.shapeNumber,
      size,
      position: { x: placement.x, y: placement.y, z: placement.z },
      rotation: placement.angle,
      widthFactor: style.widthFactor || 1
    }
    return new AcTrShape(shape, traits, style, context, true)
  }

  // Non-text/shape flag residue with an explicit shape identity.
  if (placement.element.shapeNumber != null || placement.element.shapeName) {
    const shape: AcGiShapeData = {
      name: placement.element.shapeName,
      shapeNumber: placement.element.shapeNumber,
      size,
      position: { x: placement.x, y: placement.y, z: placement.z },
      rotation: placement.angle,
      widthFactor: style.widthFactor || 1
    }
    return new AcTrShape(shape, traits, style, context, true)
  }

  return null
}

function appendComplexStrokes(
  entity: AcTrEntity,
  strokes: Array<Array<{ x: number; y: number; z?: number }>>,
  material: THREE.Material,
  box: THREE.Box3,
  traits?: AcGiSubEntityTraits,
  backgroundColor?: number
): void {
  let segmentCount = 0
  for (const stroke of strokes) {
    if (stroke.length >= 2) {
      segmentCount += stroke.length - 1
    }
  }
  if (segmentCount === 0) {
    return
  }

  // One origin for every dash. A per-dash worldOffset is a large coordinate
  // stored in float32; short dashes then snap to different grid cells and
  // the line looks pixelated when zoomed.
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (const stroke of strokes) {
    for (const p of stroke) {
      const z = p.z ?? 0
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (z < minZ) minZ = z
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
      if (z > maxZ) maxZ = z
    }
  }
  const ox = (minX + maxX) / 2
  const oy = (minY + maxY) / 2
  const oz = (minZ + maxZ) / 2
  box.expandByPoint(new THREE.Vector3(minX, minY, minZ))
  box.expandByPoint(new THREE.Vector3(maxX, maxY, maxZ))

  const positions = new Float32Array(segmentCount * 6)
  let pos = 0
  for (const stroke of strokes) {
    for (let i = 1; i < stroke.length; i++) {
      const a = stroke[i - 1]
      const b = stroke[i]
      positions[pos++] = a.x - ox
      positions[pos++] = a.y - oy
      positions[pos++] = (a.z ?? 0) - oz
      positions[pos++] = b.x - ox
      positions[pos++] = b.y - oy
      positions[pos++] = (b.z ?? 0) - oz
    }
  }

  const worldOffset = new THREE.Vector3(ox, oy, oz)
  if (material instanceof LineMaterial) {
    const geometry = new LineSegmentsGeometry()
    geometry.setPositions(positions)
    const line = new LineSegments2(geometry, material)
    line.position.copy(worldOffset)
    getSceneDrawableUserData(line).styleMaterialId = material.id
    entity.add(line)
    return
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  if (traits != null && backgroundColor != null) {
    actrStampGeometryVertexColors(geometry, traits, material, backgroundColor)
  }
  const line = new THREE.LineSegments(geometry, material)
  line.position.copy(worldOffset)
  entity.add(line)
}

/**
 * Expands a complex (TEXT/SHAPE) linetype into solid stroke pieces plus glyph
 * shells under {@link entity}. Returns `false` when the pattern is simple
 * or too dense to expand safely (caller uses the GPU dash path instead).
 */
export function buildComplexLineTypeGeometry(
  entity: AcTrEntity,
  points: AcGePoint3dLike[],
  traits: AcGiSubEntityTraits,
  context: AcTrRenderContext
): boolean {
  const pattern = traits.lineType.pattern
  const complex = isComplexLineType(pattern)
  if (!complex || !pattern || points.length < 2) {
    return false
  }

  const lineTypeScale = resolveLineTypeScale(traits, context)
  const estimatedCycles = estimateComplexLineTypeCycles(
    points,
    pattern,
    lineTypeScale
  )
  if (estimatedCycles > MAX_COMPLEX_LINETYPE_CYCLES) {
    return false
  }
  const walked = walkLineType(points, pattern, lineTypeScale)

  // Solid strokes with a lineweight-aware material. The GPU dash shader is
  // the fallback when this function returns false (simple pattern, or a
  // complex pattern over {@link MAX_COMPLEX_LINETYPE_CYCLES}).
  const material = context.styleManager.getLineMaterial(traits, false, true)
  const box = new THREE.Box3()

  appendComplexStrokes(
    entity,
    walked.strokes,
    material,
    box,
    traits,
    context.styleManager.currentBackgroundColor
  )

  for (const placement of walked.placements) {
    const glyph = createPlacementGlyph(
      placement,
      traits,
      context,
      lineTypeScale
    )
    if (glyph) {
      glyph.isLinetypeGlyph = true
      entity.add(glyph)
      // Placement point contributes until glyph geometry is drawn.
      box.expandByPoint(
        new THREE.Vector3(placement.x, placement.y, placement.z)
      )
    }
  }

  if (!box.isEmpty()) {
    entity.wcsBbox = box
  }
  return true
}

/**
 * Draws deferred glyph children of a complex-linetype entity and refreshes
 * the parent bounding box.
 *
 * Identical TEXT labels and identical SHAPE symbols share one mtext-renderer
 * pass: the template is drawn at the identity transform, then replicas take its
 * geometry and keep their own Object3D placement (hundreds of Arial mesh jobs →
 * one per unique string on the entity).
 *
 * TEXT replicas alias the leaf buffers of the template. SHAPE replicas get
 * copies: an aliased buffer is batched on its own, which costs a draw call per
 * line, while copies are packed into the common line batch.
 */
export function syncComplexLineTypeGlyphs(entity: AcTrEntity): void {
  const { textGroups, shapeGroups, others } =
    collectPendingComplexGlyphs(entity)
  for (const group of textGroups.values()) {
    syncDrawSharedGlyphGroup(group)
  }
  for (const group of shapeGroups.values()) {
    syncDrawSharedGlyphGroup(group, false)
  }
  for (const glyph of others) {
    glyph.syncDraw()
  }
  refreshComplexLineTypeBbox(entity)
}

/**
 * Async variant of {@link syncComplexLineTypeGlyphs}.
 */
export async function asyncComplexLineTypeGlyphs(
  entity: AcTrEntity
): Promise<void> {
  const { textGroups, shapeGroups, others } =
    collectPendingComplexGlyphs(entity)
  const tasks: Promise<void>[] = []
  for (const group of textGroups.values()) {
    tasks.push(drawSharedTextGroupAsync(group))
  }
  for (const group of shapeGroups.values()) {
    tasks.push(asyncDrawSharedGlyphGroup(group, false))
  }
  for (const glyph of others) {
    tasks.push(glyph.asyncDraw())
  }
  if (tasks.length > 0) {
    await Promise.all(tasks)
  }
  refreshComplexLineTypeBbox(entity)
}

/**
 * Placement of `glyph` in its parent, including a baked SHAPE placement.
 *
 * Read from `matrix`, not from position/rotation: {@link AcTrGroup} flattens
 * empty glyph shells with `matrixAutoUpdate = false` and the full placement
 * in `matrix`, which includes the transform of a nested INSERT. Position and
 * rotation still hold only the placement on the line.
 */
function snapshotSharedPlacement(glyph: AcTrGlyphEntity): THREE.Matrix4 {
  if (glyph.matrixAutoUpdate) {
    glyph.updateMatrix()
  }
  const placement = glyph.matrix.clone()
  if (glyph instanceof AcTrShape) {
    placement.multiply(glyph.takeBakedPlacement())
  }
  return placement
}

/**
 * Restores a placement taken by {@link snapshotSharedPlacement}.
 *
 * The matrix stays authoritative so a mirrored nested INSERT, which
 * position/quaternion/scale cannot represent, is kept exactly. The decomposed
 * position is still written for {@link AcTrGlyphEntity.resolveDrawMode}.
 */
function applySharedPlacement(
  glyph: AcTrGlyphEntity,
  placement: THREE.Matrix4
): void {
  glyph.matrix.copy(placement)
  glyph.matrix.decompose(glyph.position, glyph.quaternion, glyph.scale)
  glyph.matrixAutoUpdate = false
  glyph.matrixWorldNeedsUpdate = true
}

/**
 * Moves the template to the identity transform before it is drawn.
 *
 * `matrix` must be reset too: `collapseInverseParentTransformIntoPlacement`
 * would bake a stale placement into the glyph, and the caller then applies
 * it again (#856).
 */
function resetSharedTemplate(template: AcTrGlyphEntity): void {
  template.position.set(0, 0, 0)
  template.quaternion.identity()
  template.scale.set(1, 1, 1)
  template.matrixAutoUpdate = true
  template.updateMatrix()
}

/**
 * Async {@link syncDrawSharedGlyphGroup} for TEXT labels, without the yields
 * and the shared-draw count of {@link asyncDrawSharedGlyphGroup}.
 */
async function drawSharedTextGroupAsync(group: AcTrMText[]): Promise<void> {
  const { placements, clips, template } = prepareSharedGlyphGroup(group)
  await template.asyncDraw()
  applySharedGlyphCopies(group, placements, clips, template, true)
}

function prepareSharedGlyphGroup(group: AcTrGlyphEntity[]): {
  placements: THREE.Matrix4[]
  clips: AcTrGlyphClip[][]
  template: AcTrGlyphEntity
} {
  const placements = group.map(snapshotSharedPlacement)
  // The shared mesh is drawn whole, a clip cuts every place on its own.
  const clips = group.map(glyph => glyph.takeClips())
  const template = group[0]
  resetSharedTemplate(template)
  return { placements, clips, template }
}

/** Cuts placed glyphs by the clips they had before the shared draw. */
function applySharedGlyphClips(
  group: AcTrGlyphEntity[],
  clips: AcTrGlyphClip[][]
): void {
  group.forEach((glyph, i) =>
    clips[i].forEach(({ region, toRegion }) =>
      glyph.clipToRegion(region, toRegion)
    )
  )
}

function applySharedGlyphCopies(
  group: AcTrGlyphEntity[],
  placements: THREE.Matrix4[],
  clips: AcTrGlyphClip[][],
  template: AcTrGlyphEntity,
  shareGeometry: boolean
): void {
  for (let i = 0; i < group.length; i++) {
    applySharedPlacement(group[i], placements[i])
    if (i > 0) {
      group[i].adoptSharedGeometryFrom(template, shareGeometry)
    }
  }
  applySharedGlyphClips(group, clips)
}

/**
 * Draws identical complex-linetype glyphs with one renderer pass.
 *
 * SHAPE symbols bake placement into the renderer payload. Those are moved onto
 * the Object3D first so the shared mesh stays at the local origin. Each glyph
 * keeps its full placement matrix, including a nested INSERT transform.
 *
 * @param group - Glyphs that share {@link AcTrGlyphEntity.glyphStyleShareKey}.
 * @param shareGeometry - When false, replicas get their own copy of the buffers.
 */
export function syncDrawSharedGlyphGroup(
  group: AcTrGlyphEntity[],
  shareGeometry: boolean = true
): void {
  if (group.length === 0) {
    return
  }
  const { placements, clips, template } = prepareSharedGlyphGroup(group)
  template.syncDraw()
  applySharedGlyphCopies(group, placements, clips, template, shareGeometry)
}

/**
 * Async variant of {@link syncDrawSharedGlyphGroup}.
 *
 * Yields while copying large glyph groups so open-file progress can paint.
 *
 * @param group - Glyphs that share {@link AcTrGlyphEntity.glyphStyleShareKey}.
 * @param shareGeometry - When false, replicas get their own copy of the buffers.
 */
export async function asyncDrawSharedGlyphGroup(
  group: AcTrGlyphEntity[],
  shareGeometry: boolean = true
): Promise<void> {
  if (group.length === 0) {
    return
  }
  AcTrMTextRenderer.getInstance().noteSharedGlyphDraw()
  const { placements, clips, template } = prepareSharedGlyphGroup(group)
  await template.asyncDraw()
  let budgetStart = performance.now()
  for (let i = 0; i < group.length; i++) {
    applySharedPlacement(group[i], placements[i])
    if (i > 0) {
      group[i].adoptSharedGeometryFrom(template, shareGeometry)
    }
    if (i > 0 && i % 64 === 0 && performance.now() - budgetStart >= 32) {
      await new Promise<void>(resolve => setTimeout(resolve, 0))
      budgetStart = performance.now()
    }
  }
  applySharedGlyphClips(group, clips)
}

function collectPendingComplexGlyphs(entity: AcTrEntity): {
  textGroups: Map<string, AcTrMText[]>
  shapeGroups: Map<string, AcTrShape[]>
  others: AcTrGlyphEntity[]
} {
  const pending: AcTrGlyphEntity[] = []
  entity.traverse(child => {
    if (child === entity) {
      return
    }
    if (child instanceof AcTrGlyphEntity && !child.hasDrawableGeometry()) {
      pending.push(child)
    }
  })

  const textGroups = new Map<string, AcTrMText[]>()
  const shapeGroups = new Map<string, AcTrShape[]>()
  const others: AcTrGlyphEntity[] = []
  for (const glyph of pending) {
    if (glyph instanceof AcTrMText) {
      addToShareGroup(textGroups, glyph)
    } else if (glyph instanceof AcTrShape) {
      addToShareGroup(shapeGroups, glyph)
    } else {
      others.push(glyph)
    }
  }
  return { textGroups, shapeGroups, others }
}

function addToShareGroup<T extends AcTrMText | AcTrShape>(
  groups: Map<string, T[]>,
  glyph: T
): void {
  const key = glyph.linetypeGlyphShareKey
  const group = groups.get(key)
  if (group) {
    group.push(glyph)
  } else {
    groups.set(key, [glyph])
  }
}

/**
 * True when any descendant glyph shell still lacks drawable geometry.
 */
export function hasPendingComplexLineTypeGlyphs(entity: AcTrEntity): boolean {
  let pending = false
  entity.traverse(child => {
    if (child instanceof AcTrGlyphEntity && !child.hasDrawableGeometry()) {
      pending = true
    }
  })
  return pending
}

function refreshComplexLineTypeBbox(entity: AcTrEntity): void {
  const box = new THREE.Box3()
  const childBox = new THREE.Box3()
  entity.updateMatrixWorld(true)
  entity.traverse(object => {
    if (object === entity) {
      return
    }
    const mesh = object as THREE.Mesh
    if (!mesh.geometry) {
      return
    }
    const boundingBox = AcTrBufferGeometryUtil.safeComputeBoundingBox(
      mesh.geometry as THREE.BufferGeometry
    )
    if (!boundingBox) {
      return
    }
    object.updateMatrixWorld(true)
    childBox.copy(boundingBox).applyMatrix4(object.matrixWorld)
    box.union(childBox)
  })
  if (!box.isEmpty()) {
    entity.wcsBbox = box
  }
}
