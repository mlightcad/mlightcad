import { AcGeBox2d, type AcGePoint3dLike } from '@mlightcad/data-model'
import {
  AcTrBaseView,
  AcTrCamera,
  actrCompositeViewportRenderTarget,
  acTrCssRectToWcsBox,
  acTrCssTopLeftRectToGl,
  actrEnsureViewportRenderTarget,
  acTrIntersectCssRects,
  actrLookupEntityDrawOrderZ,
  AcTrOverlayViewport,
  actrPaperDrawOrderNdcZ,
  AcTrRenderer,
  actrRenderToViewportTarget,
  AcTrViewportView,
  acTrWcsBoxToCssRect,
  actrWithPaperClipStencil
} from '@mlightcad/three-renderer'
import * as THREE from 'three'

import {
  acapMatchesMouseSelection,
  acapResolveMouseNavigation
} from '../app/AcApMouseBindings.js'
import {
  type AcApNavigationQuality,
  AcApSettingManager
} from '../app/AcApSettingManager.js'
import { AcEdViewMode } from '../editor/view/AcEdBaseView.js'
import { AcTrScene } from './AcTrScene.js'

/**
 * Interface for database entity event arguments.
 * Provides context information for entity-related events.
 */
export interface AcDbEntityEventArgs {
  /** The layout view associated with the event */
  view: AcTrLayoutView
}

/**
 * Each layout has its own camera and camera control. This class represents view associated with one layout.
 *
 * A layout view manages the visual representation and interaction for a specific AutoCAD layout.
 * It provides:
 * - Camera and view controls specific to the layout
 * - Viewport management for paper space layouts
 * - View mode switching (selection, pan, etc.)
 * - Rendering coordination with viewports
 *
 * The layout view coordinates between the layout's data (entities, layers) and the visual
 * presentation, handling camera positioning, user interaction modes, and multi-viewport
 * rendering for paper space layouts.
 *
 * @example
 * ```typescript
 * const layoutView = new AcTrLayoutView(renderer, layoutId, 800, 600);
 * layoutView.mode = AcEdViewMode.PAN;
 * layoutView.render(scene);
 * ```
 */
export class AcTrLayoutView extends AcTrBaseView {
  /** The block table record ID associated with this layout */
  private _layoutBtrId: string
  /** The current view mode (selection, pan, etc.) */
  private _mode: AcEdViewMode
  private _freeOrbitEnabled = false
  private _orbitPivotPending = false
  /** Shift/Ctrl/Cmd + pan orbit while sticky free-orbit mode is off. */
  private _transientOrbitGesture = false
  /**
   * Modal 3DORBIT command session: left-drag rotates until
   * {@link endOrbitCommandSession}. Keeps the camera pose on exit.
   */
  private _orbitCommandSession = false
  /** AutoCAD-style dark target sphere shown while orbiting in a session. */
  private _orbitTargetSphere: THREE.Mesh | null = null
  private _orbitTargetSphereVisible = false
  /** Map of viewport views indexed by viewport ID */
  private _viewportViews: Map<string, AcTrViewportView>
  /** Reused offscreen target for paper-viewport model passes. */
  private _viewportTarget: THREE.WebGLRenderTarget | undefined
  /** Screen-fixed overlay viewport (snap loupe, etc.). */
  private readonly _overlayViewport: AcTrOverlayViewport
  private static readonly DRAG_LOD_MIN_PX: Record<
    AcApNavigationQuality,
    number
  > = {
    performance: 6,
    balanced: 3,
    quality: 0
  }
  private static readonly MIN_DRAWING_PX = 100
  /** Screen-space radius of the 3DORBIT target sphere (CSS pixels). */
  private static readonly ORBIT_TARGET_SPHERE_PX = 8
  private static readonly _lodDirection = new THREE.Vector3()
  private _dragging = false
  private _lodScene: THREE.Scene | undefined
  private _lodHidden: THREE.Object3D[] = []
  private _lodZoom = 0
  private _lodMinPixels = 0

  /**
   * Construct one instance of this class.
   *
   * @param renderer - Input renderer for this view
   * @param layoutBtrId - Input the id of the block table record associated the layout
   * @param width - Input width of this view in pixels
   * @param height - Input height of this view in pixels
   */
  constructor(
    renderer: AcTrRenderer,
    layoutBtrId: string,
    width: number,
    height: number
  ) {
    super(renderer, width, height)
    this._layoutBtrId = layoutBtrId
    this._mode = AcEdViewMode.SELECTION
    this._viewportViews = new Map()
    this._viewportTarget = undefined
    this._overlayViewport = new AcTrOverlayViewport(renderer)
    this._cameraControls.addEventListener('start', this.beginNavigation)
    this._cameraControls.addEventListener('end', this.endNavigation)
  }

  /**
   * Gets the block table record ID associated with this layout.
   *
   * @returns The layout's block table record ID
   */
  get layoutBtrId() {
    return this._layoutBtrId
  }

  /**
   * The view mode of the current layout view.
   * Controls how mouse interactions are interpreted (selection vs pan mode).
   */
  get mode() {
    return this._mode
  }
  set mode(value: AcEdViewMode) {
    this._mode = value
    this.updateCameraControls()
  }

  get freeOrbitEnabled(): boolean {
    return this._freeOrbitEnabled
  }

  /** Whether a modal 3DORBIT command session is active. */
  get orbitCommandSessionActive(): boolean {
    return this._orbitCommandSession
  }

  /**
   * Enables free orbit around an optional selection center. Disabling it
   * restores the XY plane while preserving the current XY center and zoom.
   */
  setFreeOrbitEnabled(enabled: boolean, pivot?: AcGePoint3dLike): void {
    if (this._freeOrbitEnabled === enabled) return
    this.endNavigation()
    if (enabled) {
      this.beginOrbitView()
    } else {
      this.endOrbitView()
    }
    this._freeOrbitEnabled = enabled
    this.updateCameraControls()
    this._orbitPivotPending = enabled && !pivot
    this.applyOrbitPivot(pivot)
  }

  /**
   * Starts a modal AutoCAD-style 3DORBIT session: left-drag rotates around
   * the target with world-Z constrained orbit. Does not toggle sticky
   * free-orbit mode. Call {@link endOrbitCommandSession} on Enter/Esc; the
   * camera pose is preserved.
   *
   * @param pivot - Optional orbit target (selection center).
   */
  beginOrbitCommandSession(pivot?: AcGePoint3dLike): void {
    if (this._orbitCommandSession) return
    this._orbitCommandSession = true
    this.beginOrbitView()
    this.applyOrbitPivot(pivot)
    this.ensureOrbitTargetSphere()
    this.updateCameraControls()
  }

  /**
   * Ends a 3DORBIT command session. Restores sticky or 2D mouse bindings
   * without calling {@link AcTrBaseView.endOrbitView}, so a tilted view stays.
   */
  endOrbitCommandSession(): void {
    if (!this._orbitCommandSession) return
    this._orbitCommandSession = false
    this._orbitTargetSphereVisible = false
    this.detachOrbitTargetSphere()
    this.updateCameraControls()
  }

  private updateCameraControls(): void {
    const controls = this._cameraControls
    if (this._orbitCommandSession) {
      controls.enableRotate = true
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN
      }
      controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN
      }
      controls.update()
      return
    }
    controls.enableRotate = this._freeOrbitEnabled
    if (this._mode === AcEdViewMode.SELECTION) {
      controls.mouseButtons = this._freeOrbitEnabled
        ? { MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }
        : { MIDDLE: THREE.MOUSE.PAN }
    } else {
      controls.mouseButtons = this._freeOrbitEnabled
        ? {
            LEFT: THREE.MOUSE.PAN,
            MIDDLE: THREE.MOUSE.PAN,
            RIGHT: THREE.MOUSE.ROTATE
          }
        : { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN }
    }
    this.configureTouchDown()
    controls.update()
  }

  /** Applies current touch settings before a gesture reaches OrbitControls. */
  configureTouchDown(): void {
    if (this._orbitCommandSession) {
      this._cameraControls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN
      }
      return
    }
    if (!this._freeOrbitEnabled) {
      this._cameraControls.touches = {
        ONE: THREE.TOUCH.PAN,
        TWO: THREE.TOUCH.DOLLY_PAN
      }
      return
    }
    const navigation = AcApSettingManager.instance.get('touchNavigation3d')
    this._cameraControls.touches = {
      ONE:
        navigation.oneFinger === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE,
      TWO:
        navigation.twoFinger === 'dolly-rotate'
          ? THREE.TOUCH.DOLLY_ROTATE
          : THREE.TOUCH.DOLLY_PAN
    }
  }

  /**
   * Selects the OrbitControls action before a mouse pointer-down reaches it.
   *
   * When the resolved action is orbit and sticky free-orbit is off, starts a
   * transient AutoCAD-style orbit gesture (beginOrbitView + enableRotate)
   * without enabling sticky mode. Call {@link endTransientOrbitGesture} on
   * pointer-up so rotate is disabled again while keeping the camera pose.
   *
   * @param event - Mouse or pen pointer-down event.
   * @param options - Model-space gate and optional selection orbit pivot.
   */
  configureMouseDown(
    event: MouseEvent,
    options?: { canOrbit?: boolean; pivot?: AcGePoint3dLike }
  ): void {
    const controls = this._cameraControls
    // 3DORBIT session: left = constrained orbit, middle = pan (AutoCAD).
    if (this._orbitCommandSession) {
      controls.mouseButtons = {}
      if (event.button === 0) {
        controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE
      } else if (event.button === 1) {
        controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN
      }
      return
    }

    const canOrbit = options?.canOrbit !== false
    const mode = this._freeOrbitEnabled ? '3d' : '2d'
    const bindings = AcApSettingManager.instance.get('mouseBindings')
    let action = acapResolveMouseNavigation(bindings, mode, event)
    if (
      !action &&
      this._mode === AcEdViewMode.PAN &&
      acapMatchesMouseSelection(bindings, mode, event)
    ) {
      const swapped = event.ctrlKey || event.metaKey || event.shiftKey
      action = swapped ? 'orbit' : 'pan'
    }

    // Paper / non–model-space layouts cannot orbit; keep pan so Shift+pan
    // does not become a dead gesture.
    if (action === 'orbit' && !canOrbit) {
      action = 'pan'
    }

    controls.mouseButtons = {}
    if (!action) return

    if (action === 'orbit' && !this._freeOrbitEnabled) {
      this.beginTransientOrbit(options?.pivot)
    }

    const swapped = event.ctrlKey || event.metaKey || event.shiftKey
    const controlAction =
      action === 'zoom'
        ? THREE.MOUSE.DOLLY
        : (action === 'pan') !== swapped
          ? THREE.MOUSE.PAN
          : THREE.MOUSE.ROTATE
    switch (event.button) {
      case 0:
        controls.mouseButtons.LEFT = controlAction
        break
      case 1:
        controls.mouseButtons.MIDDLE = controlAction
        break
      case 2:
        controls.mouseButtons.RIGHT = controlAction
        break
    }
  }

  /**
   * Ends a transient Shift+pan orbit gesture. Keeps the camera orientation and
   * does not toggle sticky free-orbit mode.
   */
  endTransientOrbitGesture = (): void => {
    if (!this._transientOrbitGesture) return
    this._transientOrbitGesture = false
    if (typeof window !== 'undefined') {
      window.removeEventListener(
        'pointerup',
        this.endTransientOrbitGesture,
        true
      )
      window.removeEventListener(
        'pointercancel',
        this.endTransientOrbitGesture,
        true
      )
    }
    if (this._freeOrbitEnabled || this._orbitCommandSession) return
    this.updateCameraControls()
  }

  private beginTransientOrbit(pivot?: AcGePoint3dLike): void {
    this.beginOrbitView()
    this._cameraControls.enableRotate = true
    if (!this._transientOrbitGesture) {
      this._transientOrbitGesture = true
      // Release may happen outside the canvas; OrbitControls listens on
      // document, so mirror that with capture listeners on window.
      if (typeof window !== 'undefined') {
        window.addEventListener(
          'pointerup',
          this.endTransientOrbitGesture,
          true
        )
        window.addEventListener(
          'pointercancel',
          this.endTransientOrbitGesture,
          true
        )
      }
    }
    this.applyOrbitPivot(pivot)
  }

  private applyOrbitPivot(pivot?: AcGePoint3dLike): void {
    if (!pivot) return
    const target = this.orbitTarget
    const shift = new THREE.Vector3(pivot.x, pivot.y, pivot.z ?? 0).sub(target)
    target.add(shift)
    this.internalCamera.position.add(shift)
    this._cameraControls.update()
  }

  private ensureOrbitTargetSphere(): void {
    if (this._orbitTargetSphere) return
    const geometry = new THREE.SphereGeometry(1, 16, 12)
    const material = new THREE.MeshBasicMaterial({
      color: 0x222222,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.92
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = 'ml-orbit-target'
    mesh.renderOrder = 999
    mesh.visible = false
    mesh.frustumCulled = false
    this._orbitTargetSphere = mesh
  }

  private detachOrbitTargetSphere(): void {
    const sphere = this._orbitTargetSphere
    if (!sphere) return
    sphere.visible = false
    sphere.parent?.remove(sphere)
  }

  /**
   * Parents / scales the 3DORBIT target sphere at {@link orbitTarget} while a
   * drag is active during a command session.
   */
  private syncOrbitTargetSphere(scene: AcTrScene): void {
    const sphere = this._orbitTargetSphere
    if (!sphere || !this._orbitCommandSession) return
    if (!sphere.parent) {
      scene.internalScene.add(sphere)
    }
    if (!this._orbitTargetSphereVisible) {
      sphere.visible = false
      return
    }
    const target = this.orbitTarget
    sphere.position.copy(target)
    const camera = this._camera.internalCamera
    const worldPerPixel =
      (camera.top - camera.bottom) / camera.zoom / Math.max(this._height, 1)
    const radius =
      AcTrLayoutView.ORBIT_TARGET_SPHERE_PX * Math.max(worldPerPixel, 1e-9)
    sphere.scale.setScalar(radius)
    sphere.visible = true
  }

  /**
   * The number of viewports in this layout view.
   * Paper space layouts can contain multiple viewports showing different views of model space.
   */
  get viewportCount() {
    return this._viewportViews.size
  }

  /**
   * All viewport views in this layout. Exposed so the editor's pick pipeline
   * can iterate viewports to implement paper-space → model-space
   * drill-through selection without having to know how this view stores its
   * viewports internally.
   *
   * Returns an iterable over `AcTrViewportView` instances (the value side
   * of the underlying `Map`); the order is insertion order, which matches
   * the order viewports were emitted by the converter. Callers that need a
   * specific viewport should resolve it via `viewportView.viewport.id`.
   */
  get viewportViews(): Iterable<AcTrViewportView> {
    return this._viewportViews.values()
  }

  /**
   * Screen-fixed overlay viewport drawn after the layout and paper viewports.
   *
   * @returns The overlay used for the snap loupe and similar HUD viewports.
   */
  get overlayViewport(): AcTrOverlayViewport {
    return this._overlayViewport
  }

  /**
   * The internal THREE camera used by this layout view.
   */
  get internalCamera() {
    return this._camera.internalCamera
  }

  /**
   * Paper-space bounding box enclosing all viewport borders in this layout.
   * Returns undefined when the layout has no viewports.
   */
  get viewportsBoundingBox(): AcGeBox2d | undefined {
    if (this._viewportViews.size === 0) return undefined
    const box = new AcGeBox2d()
    this._viewportViews.forEach(vp => {
      const vpBox = vp.viewport.box
      box.expandByPoint(vpBox.min)
      box.expandByPoint(vpBox.max)
    })
    return box.isEmpty() ? undefined : box
  }

  /**
   * Add one viewport view instance to this layout view.
   * Viewports are used in paper space layouts to show different views of the model.
   *
   * @param viewportView - Input one viewport instance to add
   */
  addViewport(viewportView: AcTrViewportView) {
    if (viewportView.drawOrderKey === undefined) {
      viewportView.drawOrderKey = actrLookupEntityDrawOrderZ(
        viewportView.viewport.id
      )
    }
    this._viewportViews.set(viewportView.viewport.id, viewportView)
  }

  /**
   * Remove the specified viewport view by its id from this layout view.
   *
   * @param id - Input the id of one viewport instance to remove
   */
  removeViewport(id: string) {
    this._viewportViews.delete(id)
  }

  /**
   * Updates the paper draw-order key of a viewport after `SORTENTSTABLE`
   * changes. Ignores ids that are not viewports of this layout.
   *
   * @param id - Object id of the `VIEWPORT` entity.
   * @param drawOrderKey - New paper-space draw-order key.
   * @returns `true` when the key changed.
   */
  setViewportDrawOrderKey(id: string, drawOrderKey: number): boolean {
    const viewportView = this._viewportViews.get(id)
    if (!viewportView || viewportView.drawOrderKey === drawOrderKey) {
      return false
    }
    viewportView.drawOrderKey = drawOrderKey
    return true
  }

  /**
   * Resize this layout view.
   * Updates the view dimensions and notifies all viewports of the size change.
   *
   * @param width - Input new width of the layout view in pixels
   * @param height - Input new height of the layout view in pixels
   */
  resize(width: number, height: number) {
    this._height = height
    this._width = width
    this._frustum = height / 2
    this.updateCameraFrustum()
    this._viewportViews.forEach(viewportView => {
      viewportView.update()
    })
  }

  /**
   * Renders the scene in this layout view.
   * Performs the main rendering pass and then renders any viewports if present.
   *
   * @param scene - The scene containing the layout data to render
   */
  render(scene: AcTrScene) {
    this.fitDepthToScene(scene)
    this.syncOrbitTargetSphere(scene)
    const quality = AcApSettingManager.instance.get('navigationQuality')
    const minPixels = AcTrLayoutView.DRAG_LOD_MIN_PX[quality]
    if (minPixels === undefined) {
      throw new Error(`Invalid navigation quality: ${quality}`)
    }
    if (this._dragging && minPixels > 0) {
      this.simplifyForNavigation(scene, minPixels)
    } else if (this._lodScene) {
      this.restoreAfterNavigation()
    }
    const needsRedraw = this.renderPaperAndViewports(scene)
    this.drawOverlay(scene)
    return needsRedraw
  }

  /**
   * Offscreen export pass: paper-space content plus paper viewports.
   *
   * Matches the interactive paper pass without navigation LOD or HUD
   * overlays. Raster export must use this instead of
   * {@link AcTrBaseView.renderObject}, which only draws the active layout
   * object and leaves model space (shown through viewports) blank.
   *
   * Depth fit still runs so elevated model geometry is not clipped, but the
   * pending free-orbit pivot is left untouched — export must not consume it
   * or shift {@link AcTrBaseView.orbitTarget} while the convertor only
   * restores the orthographic frustum.
   *
   * @param scene - Scene with the active paper layout and model-space layout
   */
  renderForExport(scene: AcTrScene) {
    const pendingOrbitPivot = this._orbitPivotPending
    this._orbitPivotPending = false
    try {
      this.fitDepthToScene(scene)
    } finally {
      this._orbitPivotPending = pendingOrbitPivot
    }
    if (this._lodScene) {
      this.restoreAfterNavigation()
    }
    // Export sizes can be far larger than the canvas; do not keep a target of
    // either size across the switch.
    this.releaseViewportTarget()
    try {
      this.renderPaperAndViewports(scene)
    } finally {
      this.releaseViewportTarget()
    }
  }

  /**
   * Frees the offscreen paper-viewport target. The next paper frame creates it
   * again, so this is safe for inactive layouts as well as discarded ones.
   */
  releaseViewportTarget() {
    this._viewportTarget?.dispose()
    this._viewportTarget = undefined
  }

  /**
   * Clears, draws the active layout, then scissor-renders model space through
   * each paper-space viewport.
   */
  private renderPaperAndViewports(scene: AcTrScene) {
    this._renderer.clear()
    const needsRedraw = this._renderer.render(scene.internalScene, this._camera)
    const modelSpaceLayout = scene.modelSpaceLayout
    if (modelSpaceLayout) {
      this.drawViewports(modelSpaceLayout.internalObject, scene)
    }
    return needsRedraw
  }

  /** Marks a ViewCube-driven camera gesture as active. */
  beginNavigation = () => {
    this._dragging = true
    if (this._orbitCommandSession) {
      this._orbitTargetSphereVisible = true
    }
  }

  /** Restores full scene detail after a camera gesture ends. */
  endNavigation = () => {
    this.endTransientOrbitGesture()
    if (this._orbitCommandSession) {
      this._orbitTargetSphereVisible = false
    }
    if (!this._dragging && !this._lodScene) return
    this._dragging = false
    this.restoreAfterNavigation()
    this.events.viewChanged.dispatch({ view: this })
  }

  private simplifyForNavigation(scene: AcTrScene, minPixels: number): void {
    const root = scene.internalScene
    const camera = this._camera.internalCamera
    if (
      this._lodScene === root &&
      this._lodZoom === camera.zoom &&
      this._lodMinPixels === minPixels
    ) {
      return
    }
    this.restoreAfterNavigation()

    root.updateMatrixWorld(true)
    root.matrixWorldAutoUpdate = false
    this._lodScene = root
    this._lodZoom = camera.zoom
    this._lodMinPixels = minPixels

    const worldPerPixel =
      (camera.top - camera.bottom) / camera.zoom / Math.max(this._height, 1)
    const box = scene.activeLayout?.box
    const drawingPixels = box?.isEmpty()
      ? 0
      : (box?.getSize(AcTrLayoutView._lodDirection).length() ?? 0) /
        worldPerPixel
    const minDiameter =
      drawingPixels < AcTrLayoutView.MIN_DRAWING_PX
        ? 0
        : minPixels * worldPerPixel
    root.traverse(object => {
      if (!object.visible || !(object as THREE.Mesh).geometry) return
      const drawable = object as THREE.Mesh & {
        isLine?: boolean
        isInstancedMesh?: boolean
        instanceMatrix?: THREE.InstancedBufferAttribute
        count?: number
      }
      if (!(drawable.isMesh || drawable.isLine)) return
      const geometry = drawable.geometry
      if (!geometry.attributes.position) return
      if (!geometry.boundingSphere) geometry.computeBoundingSphere()
      const sphere = geometry.boundingSphere
      if (!sphere || !Number.isFinite(sphere.radius)) return

      let scale = drawable.matrixWorld.getMaxScaleOnAxis()
      if (drawable.isInstancedMesh && drawable.instanceMatrix) {
        scale *= AcTrLayoutView.maxInstanceScale(
          drawable.instanceMatrix.array,
          drawable.count ?? 0
        )
      }
      if (sphere.radius * 2 * scale < minDiameter) {
        drawable.visible = false
        this._lodHidden.push(drawable)
      }
    })
  }

  private static maxInstanceScale(
    matrices: ArrayLike<number>,
    count: number
  ): number {
    let max = 0
    for (let i = 0; i < count; i++) {
      const offset = i * 16
      const x = Math.hypot(
        matrices[offset],
        matrices[offset + 1],
        matrices[offset + 2]
      )
      const y = Math.hypot(
        matrices[offset + 4],
        matrices[offset + 5],
        matrices[offset + 6]
      )
      const z = Math.hypot(
        matrices[offset + 8],
        matrices[offset + 9],
        matrices[offset + 10]
      )
      max = Math.max(max, x, y, z)
    }
    return max
  }

  private restoreAfterNavigation(): void {
    for (const object of this._lodHidden) object.visible = true
    this._lodHidden.length = 0
    if (this._lodScene) this._lodScene.matrixWorldAutoUpdate = true
    this._lodScene = undefined
  }

  /**
   * Fits every camera used by this view (main, paper-space viewports, snap
   * loupe) to the scene AABB so elevated geometry and tilted ViewCube views
   * of large flat drawings are not clipped by the near/far planes.
   */
  private fitDepthToScene(scene: AcTrScene) {
    const clipBox = new THREE.Box3()
    let minZ = Infinity
    let maxZ = -Infinity
    for (const layout of [scene.activeLayout, scene.modelSpaceLayout]) {
      if (!layout) continue
      const box = layout.box
      if (box && !box.isEmpty()) {
        clipBox.union(box)
      }
      const range = layout.depthRange
      if (!range || range.isEmpty) continue
      minZ = Math.min(minZ, range.min)
      maxZ = Math.max(maxZ, range.max)
    }
    if (Number.isFinite(minZ) && Number.isFinite(maxZ)) {
      if (clipBox.isEmpty()) {
        const half = 500
        clipBox.min.set(-half, -half, minZ)
        clipBox.max.set(half, half, maxZ)
      } else if (
        AcTrCamera.isUsableDepthZ(clipBox.min.z) &&
        AcTrCamera.isUsableDepthZ(clipBox.max.z)
      ) {
        clipBox.min.z = Math.min(clipBox.min.z, minZ)
        clipBox.max.z = Math.max(clipBox.max.z, maxZ)
      } else {
        // A corrupt vertex (~1e83) must not keep the packed draw-order Z
        // from reaching fitSceneClipBox — that rejection leaves the default
        // ±500 band and clips every entity past the first few hundred.
        clipBox.min.z = minZ
        clipBox.max.z = maxZ
      }
    }
    if (!clipBox.isEmpty()) {
      if (
        this._orbitPivotPending &&
        AcTrCamera.isUsableDepthZ(clipBox.min.z) &&
        AcTrCamera.isUsableDepthZ(clipBox.max.z)
      ) {
        this._orbitPivotPending = false
        const centerZ = (clipBox.min.z + clipBox.max.z) / 2
        const shiftZ = centerZ - this.orbitTarget.z
        this.orbitTarget.z = centerZ
        this.internalCamera.position.z += shiftZ
        this._cameraControls.update()
      }
      this.fitSceneClipBox(clipBox)
    } else {
      this.fitDepthRange(minZ, maxZ)
    }
    this._viewportViews.forEach(view => view.fitDepthRange(minZ, maxZ))
    this._overlayViewport.fitDepthRange(minZ, maxZ)
  }

  /**
   * Draw viewports into the current rendering context.
   * Handles the complex rendering process for paper space layouts that contain
   * multiple viewports, each with their own view of model space.
   *
   * @param scene - Input the scene object to draw in each viewport
   */
  private drawViewports(scene: THREE.Object3D, lightingScene: AcTrScene) {
    if (this._viewportViews.size > 0) {
      // Store autoClear flag value
      const autoClear = this._renderer.autoClear
      this._renderer.autoClear = false

      const oldViewport = new THREE.Vector4()
      this._renderer.getViewport(oldViewport)

      const visibility = scene.visible
      scene.visible = true
      const views = [...this._viewportViews.values()]
      for (const view of views) {
        if (view.drawOrderKey === undefined) {
          view.drawOrderKey = actrLookupEntityDrawOrderZ(view.viewport.id)
        }
      }
      views.sort(
        (a, b) => (a.drawOrderKey ?? Infinity) - (b.drawOrderKey ?? Infinity)
      )
      const canInterleave = views.every(view => view.drawOrderKey !== undefined)
      if (canInterleave) {
        this.drawViewportsInPaperOrder(scene, views, lightingScene)
      } else {
        // Snapshots / opens that never reserved a VIEWPORT key keep the old
        // "every viewport on top of paper" pass.
        this._renderer.clearDepth()
        views.forEach(viewportView => {
          lightingScene.followDefaultLighting(viewportView.internalCamera)
          viewportView.render(scene)
        })
      }
      lightingScene.followDefaultLighting(this.internalCamera)
      scene.visible = visibility

      this._renderer.setViewport(
        oldViewport.x,
        oldViewport.y,
        oldViewport.z,
        oldViewport.w
      )

      // Restore autoClear flag vlaue
      this._renderer.autoClear = autoClear
    }
  }

  /**
   * Draws each paper viewport at its `VIEWPORT` draw-order depth so later
   * paper entities cover the model content and earlier paper stays behind it.
   */
  private drawViewportsInPaperOrder(
    scene: THREE.Object3D,
    views: AcTrViewportView[],
    lightingScene: AcTrScene
  ) {
    const gl = this._renderer.internalRenderer
    const paperCamera = this.internalCamera
    for (const viewportView of views) {
      const key = viewportView.drawOrderKey
      if (key === undefined || viewportView.viewport.viewportOff) continue
      const pass = viewportView.computeOnscreenPass()
      if (!pass) continue

      const target = actrEnsureViewportRenderTarget(
        gl,
        this._viewportTarget,
        this._width,
        this._height
      )
      this._viewportTarget = target
      lightingScene.followDefaultLighting(viewportView.internalCamera)
      actrRenderToViewportTarget(gl, target, () => {
        viewportView.renderModelToCurrentTarget(scene)
      })

      const box = viewportView.viewport.box
      const ndcZ = actrPaperDrawOrderNdcZ(
        paperCamera,
        {
          x: (box.min.x + box.max.x) / 2,
          y: (box.min.y + box.max.y) / 2
        },
        key
      )
      const cssGl = acTrCssTopLeftRectToGl(pass.hit, this._height)
      this._renderer.setViewport(0, 0, this._width, this._height)
      this._renderer.setScissor(cssGl.x, cssGl.y, cssGl.width, cssGl.height)
      this._renderer.setScissorTest(true)
      try {
        actrCompositeViewportRenderTarget(
          gl,
          target,
          ndcZ,
          paperCamera,
          viewportView.viewport.clipBoundary
        )
      } finally {
        this._renderer.setScissorTest(false)
      }
    }
  }

  /**
   * Draws the screen-fixed overlay viewport (magnified snap loupe) on top of
   * the main layout. Nested paper-space viewports that intersect the overlay
   * are scissor-clipped so model content stays visible inside the loupe.
   *
   * @param scene - Scene containing the active layout and model-space layout.
   */
  private drawOverlay(scene: AcTrScene) {
    const overlay = this._overlayViewport
    if (!overlay.visible) return
    overlay.render(scene.internalScene, this._height)
    const modelSpaceLayout = scene.modelSpaceLayout
    if (!modelSpaceLayout || this._viewportViews.size === 0) return
    this.drawOverlayViewports(modelSpaceLayout.internalObject, overlay, scene)
  }

  /**
   * For each paper-space viewport that intersects the overlay, draws the
   * corresponding model-space content into the overlap with a nested scissor.
   *
   * @param modelScene - Model-space scene graph to draw inside nested viewports.
   * @param overlay - Overlay whose screen rect and view box define the loupe.
   */
  private drawOverlayViewports(
    modelScene: THREE.Object3D,
    overlay: AcTrOverlayViewport,
    lightingScene: AcTrScene
  ) {
    const loupe = overlay.screenRect
    const viewBox = overlay.viewBox
    const visibility = modelScene.visible
    modelScene.visible = true
    this._viewportViews.forEach(viewportView => {
      if (viewportView.viewport.viewportOff) return
      const magRect = acTrWcsBoxToCssRect(
        viewportView.viewport.box,
        viewBox,
        loupe
      )
      const hit = acTrIntersectCssRects(magRect, loupe)
      if (!hit) return
      const paperHit = acTrCssRectToWcsBox(hit, viewBox, loupe)
      const modelBox = new AcGeBox2d()
      modelBox.expandByPoint(
        viewportView.paperPointToModel({ x: paperHit.minX, y: paperHit.minY })
      )
      modelBox.expandByPoint(
        viewportView.paperPointToModel({ x: paperHit.maxX, y: paperHit.minY })
      )
      modelBox.expandByPoint(
        viewportView.paperPointToModel({ x: paperHit.maxX, y: paperHit.maxY })
      )
      modelBox.expandByPoint(
        viewportView.paperPointToModel({ x: paperHit.minX, y: paperHit.maxY })
      )
      if (modelBox.isEmpty()) return
      viewportView.withFrozenLayersHidden(modelScene, () => {
        const loupeGl = acTrCssTopLeftRectToGl(loupe, this._height)
        this._renderer.setViewport(
          loupeGl.x,
          loupeGl.y,
          loupeGl.width,
          loupeGl.height
        )
        lightingScene.followDefaultLighting(overlay.internalCamera)
        actrWithPaperClipStencil(
          this._renderer.internalRenderer,
          overlay.internalCamera,
          viewportView.viewport.clipBoundary,
          () => {
            overlay.renderNested(
              modelScene,
              modelBox,
              hit,
              hit,
              this._height,
              viewportView.viewport.viewTwistAngle
            )
          },
          modelScene
        )
      })
    })
    lightingScene.followDefaultLighting(this.internalCamera)
    modelScene.visible = visibility
  }
}
