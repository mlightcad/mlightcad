import {
  acdbIsDefaultPaperSpaceViewport,
  AcGeBox2d,
  AcGePoint2d,
  AcGePoint2dLike,
  AcGiViewport
} from '@mlightcad/data-model'
import * as THREE from 'three'

import { AcTrRenderer } from '../renderer/AcTrRenderer.js'
import { applyAnnotationScalePass } from './AcTrAnnotationScale.js'
import { AcTrBaseView } from './AcTrBaseView.js'
import {
  type AcTrCssRect,
  acTrCssRectToWcsBox,
  acTrCssTopLeftRectToGl,
  acTrIntersectCssRects
} from './AcTrCssRect.js'
import { actrWithPaperClipStencil } from './AcTrViewportClip.js'

/**
 * This class represents view to show viewport.
 */
export class AcTrViewportView extends AcTrBaseView {
  private _parentView: AcTrBaseView
  private _viewport: AcGiViewport
  /**
   * Paper-space draw-order key of the `VIEWPORT` entity. When set, the layout
   * view composites this viewport at that depth so later paper entities cover
   * the model content.
   */
  drawOrderKey: number | undefined

  /**
   * Calcuate the bounding box of this viewport in client window coordinate system
   */
  static calculateViewportWindowBox(
    parentView: AcTrBaseView,
    viewport: AcGiViewport
  ) {
    const wcsViewportBox = viewport.box
    const cwcsViewportBox = new AcGeBox2d()
    cwcsViewportBox.expandByPoint(parentView.worldToScreen(wcsViewportBox.min))
    cwcsViewportBox.expandByPoint(parentView.worldToScreen(wcsViewportBox.max))
    return cwcsViewportBox
  }

  /**
   * Returns `true` when the given viewport is AutoCAD's overall / system
   * paper-space viewport (must not draw a border or show model content).
   *
   * Delegates to {@link acdbIsDefaultPaperSpaceViewport}: AutoCAD identifies
   * that viewport by ID `1` (DXF group 69); unpanned overall also
   * `looksAtItself`. LibreDWG may reassign IDs across layouts — the
   * libredwg-converter restores per-layout ID `1` so this stays AutoCAD-like.
   * Geometric near-1:1 / panned-window heuristics are intentionally not used.
   *
   * @param viewport the viewport read from `AcDbViewport.toGiViewport()`
   *                 (or the database entity, which exposes the same
   *                 `centerPoint`/`viewCenter`/`number` properties).
   */
  static isDefaultPaperSpaceViewport(viewport: {
    number: number
    centerPoint: { x: number; y: number }
    viewCenter: { x: number; y: number }
    width?: number
    height?: number
    viewHeight?: number
    viewTarget?: { x: number; y: number }
  }): boolean {
    return acdbIsDefaultPaperSpaceViewport(viewport)
  }

  /**
   * Construct one instance of this class.
   * @param parentView Input parent view of this viewport view. The parent view contains this viewport view.
   * @param viewport Input the viewport associated with this viewport view.
   * @param renderer Input renderer to draw this viewport view
   */
  constructor(
    parentView: AcTrBaseView,
    viewport: AcGiViewport,
    renderer: AcTrRenderer
  ) {
    const viewportWindowBox = AcTrViewportView.calculateViewportWindowBox(
      parentView,
      viewport
    )
    const viewportSize = viewportWindowBox.size
    super(renderer, viewportSize.width, viewportSize.height)
    this._parentView = parentView
    this._viewport = viewport.clone()
    this.drawOrderKey = undefined
    this._frustum *= viewport.height / parentView.height
    this.zoomTo(this._viewport.viewBox)
    this.viewTwistAngle = this._viewport.viewTwistAngle
    this.enabled = false
  }

  /**
   * The viewport associated with this viewport view.
   */
  get viewport() {
    return this._viewport
  }

  /**
   * Update camera of this viewport
   */
  update() {
    this.zoomTo(this._viewport.viewBox, 1.0)
    this.viewTwistAngle = this._viewport.viewTwistAngle
  }

  /**
   * Returns true when the given point (in paper-space WCS) lies within the
   * viewport's rectangular border. Used by selection drill-through to
   * decide whether a click should resolve against the model-space content
   * shown through this viewport.
   */
  containsPaperPoint(paperPt: AcGePoint2dLike): boolean {
    if (this._viewport.viewportOff) return false
    const clip = this._viewport.clipBoundary
    if (clip && clip.length >= 3) {
      return pointInClipPolygon(paperPt, clip)
    }
    const box = this._viewport.box
    return (
      paperPt.x >= box.min.x &&
      paperPt.x <= box.max.x &&
      paperPt.y >= box.min.y &&
      paperPt.y <= box.max.y
    )
  }

  /**
   * Returns true when the given paper-space point is within `tolerance` of
   * the viewport's border (any of the four edges). Used to distinguish the
   * "click on the viewport frame to select it" gesture from the "click
   * inside to drill into model space" gesture. Tolerance is in paper-space
   * WCS units — the caller is responsible for converting from screen
   * pixels (typically via `selectionBoxSize` already in WCS via
   * `pointToBox`).
   */
  isNearPaperBorder(paperPt: AcGePoint2dLike, tolerance: number): boolean {
    const clip = this._viewport.clipBoundary
    if (clip && clip.length >= 3) {
      return distanceToClipPolygon(paperPt, clip) <= tolerance
    }
    const box = this._viewport.box
    const inside =
      paperPt.x >= box.min.x &&
      paperPt.x <= box.max.x &&
      paperPt.y >= box.min.y &&
      paperPt.y <= box.max.y
    if (!inside) return false
    const distLeft = Math.abs(paperPt.x - box.min.x)
    const distRight = Math.abs(paperPt.x - box.max.x)
    const distBottom = Math.abs(paperPt.y - box.min.y)
    const distTop = Math.abs(paperPt.y - box.max.y)
    return Math.min(distLeft, distRight, distBottom, distTop) <= tolerance
  }

  /**
   * Transforms a point from paper-space WCS into the model-space WCS that
   * is visible through this viewport.
   *
   * Maps the paper rectangle onto the DCS view (`viewBox` size around its
   * center), then rotates by {@link AcGiViewport.viewTwistAngle} so a
   * non-zero DVIEW twist matches `AcGiViewport.dcsCenterToWcs` and the
   * camera applied after zoom-to-fit.
   */
  paperPointToModel(paperPt: AcGePoint2dLike): AcGePoint2d {
    const paperBox = this._viewport.box
    const modelBox = this._viewport.viewBox
    const paperW = paperBox.max.x - paperBox.min.x
    const paperH = paperBox.max.y - paperBox.min.y
    const centerX = (modelBox.min.x + modelBox.max.x) / 2
    const centerY = (modelBox.min.y + modelBox.max.y) / 2
    if (paperW <= 0 || paperH <= 0) {
      return new AcGePoint2d(centerX, centerY)
    }
    const localX =
      ((paperPt.x - paperBox.min.x) / paperW - 0.5) *
      (modelBox.max.x - modelBox.min.x)
    const localY =
      ((paperPt.y - paperBox.min.y) / paperH - 0.5) *
      (modelBox.max.y - modelBox.min.y)
    const twist = this._viewport.viewTwistAngle
    if (!Number.isFinite(twist) || twist === 0) {
      return new AcGePoint2d(centerX + localX, centerY + localY)
    }
    const cos = Math.cos(twist)
    const sin = Math.sin(twist)
    return new AcGePoint2d(
      centerX + localX * cos - localY * sin,
      centerY + localX * sin + localY * cos
    )
  }

  /**
   * Transforms a point from the model-space WCS visible through this
   * viewport back into paper-space WCS. Inverse of {@link paperPointToModel}.
   */
  modelPointToPaper(modelPt: AcGePoint2dLike): AcGePoint2d {
    const paperBox = this._viewport.box
    const modelBox = this._viewport.viewBox
    const paperW = paperBox.max.x - paperBox.min.x
    const paperH = paperBox.max.y - paperBox.min.y
    const modelW = modelBox.max.x - modelBox.min.x
    const modelH = modelBox.max.y - modelBox.min.y
    const paperCenterX = (paperBox.min.x + paperBox.max.x) / 2
    const paperCenterY = (paperBox.min.y + paperBox.max.y) / 2
    if (modelW <= 0 || modelH <= 0) {
      return new AcGePoint2d(paperCenterX, paperCenterY)
    }
    const centerX = (modelBox.min.x + modelBox.max.x) / 2
    const centerY = (modelBox.min.y + modelBox.max.y) / 2
    let localX = modelPt.x - centerX
    let localY = modelPt.y - centerY
    const twist = this._viewport.viewTwistAngle
    if (Number.isFinite(twist) && twist !== 0) {
      const cos = Math.cos(-twist)
      const sin = Math.sin(-twist)
      const rotatedX = localX * cos - localY * sin
      const rotatedY = localX * sin + localY * cos
      localX = rotatedX
      localY = rotatedY
    }
    return new AcGePoint2d(
      paperCenterX + (localX / modelW) * paperW,
      paperCenterY + (localY / modelH) * paperH
    )
  }

  /**
   * Returns the paper→model scale factor for this viewport (greater than 1
   * means model is "larger" than what paper shows, i.e. the viewport zooms
   * out). Useful to convert a tolerance/hit-radius expressed in paper-space
   * WCS into the equivalent radius in model-space DCS for spatial-index
   * searches.
   */
  get paperToModelScale(): number {
    const paperBox = this._viewport.box
    const modelBox = this._viewport.viewBox
    const paperW = paperBox.max.x - paperBox.min.x
    if (paperW <= 0) return 1
    return (modelBox.max.x - modelBox.min.x) / paperW
  }

  /**
   * Clips this paper viewport to the parent canvas and returns the CSS
   * rectangle plus the model-space box that should fill it.
   *
   * A zoomed paper viewport can map to more CSS pixels than WebGL
   * `MAX_VIEWPORT_DIMS`. Clamping that rect shifts NDC (right-side content
   * appears in view) and further zoom draws nothing. The on-screen
   * intersection stays within GPU limits.
   *
   * @returns On-canvas CSS rect and matching model box, or `null` when the
   *   viewport is fully off-screen or has an empty mapping.
   */
  computeOnscreenPass(): { hit: AcTrCssRect; modelBox: AcGeBox2d } | null {
    const viewportWindowBox = AcTrViewportView.calculateViewportWindowBox(
      this._parentView,
      this._viewport
    )
    if (viewportWindowBox.isEmpty()) return null
    const size = viewportWindowBox.size
    const cssVp: AcTrCssRect = {
      x: viewportWindowBox.min.x,
      y: viewportWindowBox.min.y,
      width: size.width,
      height: size.height
    }
    const hit = acTrIntersectCssRects(cssVp, {
      x: 0,
      y: 0,
      width: this._parentView.width,
      height: this._parentView.height
    })
    if (!hit) return null
    // Map the CSS clip onto the DCS view box. Do not send corners through
    // `paperPointToModel`: that applies `viewTwistAngle`, and `render()`
    // already re-applies twist after `zoomTo`. Using the twisted AABB would
    // zoom out fully on-screen twisted viewports.
    const mapped = acTrCssRectToWcsBox(hit, this._viewport.viewBox, cssVp)
    const modelBox = new AcGeBox2d()
    modelBox.expandByPoint({ x: mapped.minX, y: mapped.minY })
    modelBox.expandByPoint({ x: mapped.maxX, y: mapped.maxY })
    if (modelBox.isEmpty()) return null
    return { hit, modelBox }
  }

  /**
   * Renders model-space content into the currently bound target at the
   * viewport's on-screen position, without the paper clip. Used when the
   * layout view composites the result at the viewport's paper draw-order depth.
   *
   * @param scene - Model-space scene graph.
   * @returns The on-screen pass that was rendered, or `null` when skipped.
   */
  renderModelToCurrentTarget(scene: THREE.Object3D) {
    if (this._viewport.viewportOff) return null
    const pass = this.computeOnscreenPass()
    if (!pass) return null

    this._width = pass.hit.width
    this._height = pass.hit.height
    this._frustum = pass.hit.height / 2
    this.zoomTo(pass.modelBox, 1.0)
    this.viewTwistAngle = this._viewport.viewTwistAngle

    const gl = acTrCssTopLeftRectToGl(pass.hit, this._parentView.height)
    this.withFrozenLayersHidden(scene, () => {
      this.withAnnotationScaleApplied(scene, () => {
        this._renderer.setViewport(gl.x, gl.y, gl.width, gl.height)
        this._renderer.render(scene, this._camera)
      })
    })
    return pass
  }

  /**
   * Render the specified scene in this viewport view
   * @param scene Input the scene to render
   */
  render(scene: THREE.Object3D) {
    if (this._viewport.viewportOff) return
    const pass = this.computeOnscreenPass()
    if (!pass) return

    this._width = pass.hit.width
    this._height = pass.hit.height
    this._frustum = pass.hit.height / 2
    this.zoomTo(pass.modelBox, 1.0)
    this.viewTwistAngle = this._viewport.viewTwistAngle

    const gl = acTrCssTopLeftRectToGl(pass.hit, this._parentView.height)
    this._renderer.setViewport(
      0,
      0,
      this._parentView.width,
      this._parentView.height
    )
    this._renderer.setScissor(gl.x, gl.y, gl.width, gl.height)
    this._renderer.setScissorTest(true)

    try {
      this.withFrozenLayersHidden(scene, () => {
        this.withAnnotationScaleApplied(scene, () => {
          actrWithPaperClipStencil(
            this._renderer.internalRenderer,
            this._parentView.internalCamera,
            this._viewport.clipBoundary,
            () => {
              this._renderer.setViewport(gl.x, gl.y, gl.width, gl.height)
              this._renderer.render(scene, this._camera)
            },
            scene
          )
        })
      })
    } finally {
      this._renderer.setScissorTest(false)
    }
  }

  /**
   * Runs `draw` while annotative model-space drawables are rescaled (or hidden)
   * for this viewport's annotation scale, then restores prior transforms.
   */
  withAnnotationScaleApplied(scene: THREE.Object3D, draw: () => void): void {
    const factor = this._viewport.annotationScaleFactor
    if (!(factor > 0)) {
      draw()
      return
    }
    const restore = applyAnnotationScalePass(scene, {
      annotationScaleFactor: factor,
      // AutoCAD ANNOALLVISIBLE initial value is 1 (show unsupported).
      annoAllVisible: this._renderer.context?.database?.annoallvisible !== false
    })
    try {
      draw()
    } finally {
      restore()
    }
  }

  /**
   * Runs `draw` while model-space layers frozen in this viewport (VPLAYER /
   * DXF group 331) stay hidden, then restores their previous visibility.
   *
   * The snap loupe uses this around its nested model pass so frozen layers
   * stay hidden there as well. Restoration runs even when `draw` throws.
   *
   * @param scene - Model-space scene whose direct children are layer groups.
   * @param draw - Render callback that must observe the frozen-layer state.
   */
  withFrozenLayersHidden(scene: THREE.Object3D, draw: () => void): void {
    const restored = this.hideFrozenLayers(scene)
    try {
      draw()
    } finally {
      for (const [object, visible] of restored) {
        object.visible = visible
      }
    }
  }

  /**
   * Temporarily hides model-space layer groups listed in
   * {@link AcGiViewport.frozenLayers}. Layer groups are expected to use the
   * AutoCAD layer name as {@link THREE.Object3D.name}.
   *
   * @returns Entries whose `visible` flag was changed, for restoration.
   */
  private hideFrozenLayers(
    scene: THREE.Object3D
  ): Array<[THREE.Object3D, boolean]> {
    const frozen = this._viewport.frozenLayers
    if (!frozen || frozen.length === 0) return []

    const frozenNames = new Set(frozen)
    const restored: Array<[THREE.Object3D, boolean]> = []
    for (const child of scene.children) {
      if (!frozenNames.has(child.name) || !child.visible) continue
      restored.push([child, child.visible])
      child.visible = false
    }
    return restored
  }
}

function pointInClipPolygon(
  point: AcGePoint2dLike,
  polygon: readonly AcGePoint2dLike[]
): boolean {
  if (polygon.length < 3) {
    return false
  }
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const pi = polygon[i]
    const pj = polygon[j]
    const intersects =
      pi.y > point.y !== pj.y > point.y &&
      point.x < ((pj.x - pi.x) * (point.y - pi.y)) / (pj.y - pi.y) + pi.x
    if (intersects) {
      inside = !inside
    }
  }
  return inside
}

function distanceToClipPolygon(
  point: AcGePoint2dLike,
  polygon: readonly AcGePoint2dLike[]
): number {
  if (polygon.length < 2) {
    return Number.POSITIVE_INFINITY
  }
  let min = Number.POSITIVE_INFINITY
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    min = Math.min(min, distanceToClipSegment(point, a, b))
  }
  return min
}

function distanceToClipSegment(
  point: AcGePoint2dLike,
  a: AcGePoint2dLike,
  b: AcGePoint2dLike
): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq <= 0) {
    return Math.hypot(point.x - a.x, point.y - a.y)
  }
  let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}
