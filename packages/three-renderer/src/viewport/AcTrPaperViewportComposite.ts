import * as THREE from 'three'

import { actrWithPaperClipStencil } from './AcTrViewportClip.js'

/** MSAA samples matching the default antialiased canvas framebuffer. */
const CANVAS_SAMPLES = 4

const _paperPoint = new THREE.Vector3()
const _clearColor = new THREE.Color()

/**
 * NDC depth of a paper-space point after the draw-order key shift.
 *
 * Matches the live-viewer vertex patch
 * `gl_Position.z += projectionMatrix[2][2] * drawOrderKey * gl_Position.w`.
 * The result is clamped to the clip volume: a viewport whose border is not
 * drawn never widens the camera depth range, and an out-of-range depth would
 * clip its whole content away.
 *
 * @param camera - Paper-space camera that produced the current depth buffer.
 * @param paperPoint - Point on the paper plane (viewport centre is enough in 2D).
 * @param drawOrderKey - Paper-space draw-order key of the `VIEWPORT` entity.
 */
export function actrPaperDrawOrderNdcZ(
  camera: THREE.Camera,
  paperPoint: { x: number; y: number; z?: number },
  drawOrderKey: number
): number {
  camera.updateMatrixWorld()
  _paperPoint.set(paperPoint.x, paperPoint.y, paperPoint.z ?? 0)
  _paperPoint.project(camera)
  const ndcZ =
    _paperPoint.z + camera.projectionMatrix.elements[10]! * drawOrderKey
  return THREE.MathUtils.clamp(ndcZ, -1, 1)
}

/**
 * Returns an offscreen target with the same pixel size as the destination,
 * reusing `target` when possible.
 *
 * Every viewport of a layout shares one destination-sized target, so frames
 * with several differently sized viewports do not reallocate GPU storage.
 * Multisampling follows the bound destination: the canvas is antialiased,
 * export render targets use their own sample count.
 *
 * @param renderer - Renderer with the final destination currently bound.
 * @param target - Target from the previous frame, if any.
 * @param cssWidth - Destination CSS width.
 * @param cssHeight - Destination CSS height.
 */
export function actrEnsureViewportRenderTarget(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget | undefined,
  cssWidth: number,
  cssHeight: number
): THREE.WebGLRenderTarget {
  const pixelRatio = renderer.getPixelRatio()
  const width = Math.max(1, Math.floor(cssWidth * pixelRatio))
  const height = Math.max(1, Math.floor(cssHeight * pixelRatio))
  const samples = renderer.getRenderTarget()?.samples ?? CANVAS_SAMPLES
  if (target && target.samples === samples) {
    // No-op when the size is unchanged.
    target.setSize(width, height)
    return target
  }
  target?.dispose()
  const created = new THREE.WebGLRenderTarget(width, height, {
    depthBuffer: true,
    stencilBuffer: false,
    samples
  })
  created.texture.colorSpace = renderer.outputColorSpace
  return created
}

/**
 * Clears `target` to transparent, runs `draw` with it bound, then restores the
 * previous destination and clear state, even when `draw` throws.
 *
 * @param renderer - WebGL renderer.
 * @param target - Target from {@link actrEnsureViewportRenderTarget}.
 * @param draw - Draws the model pass at its final destination position.
 */
export function actrRenderToViewportTarget(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  draw: () => void
): void {
  const previousTarget = renderer.getRenderTarget()
  const previousAutoClear = renderer.autoClear
  const previousClear = renderer.getClearColor(_clearColor).getHex()
  const previousAlpha = renderer.getClearAlpha()
  try {
    renderer.setRenderTarget(target)
    renderer.autoClear = false
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    draw()
  } finally {
    renderer.setClearColor(previousClear, previousAlpha)
    renderer.autoClear = previousAutoClear
    renderer.setRenderTarget(previousTarget)
  }
}

const compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const compositeScene = new THREE.Scene()
const compositeMaterial = new THREE.ShaderMaterial({
  uniforms: {
    map: { value: null },
    ndcZ: { value: 0 }
  },
  vertexShader: `
uniform float ndcZ;
void main() {
  gl_Position = vec4(position.xy, ndcZ, 1.0);
}`,
  // Blending into a transparent target leaves premultiplied colour. Undo that
  // before the output transfer so normal blending does not apply alpha twice.
  fragmentShader: `
uniform sampler2D map;
void main() {
  vec4 texel = texelFetch(map, ivec2(gl_FragCoord.xy), 0);
  if (texel.a < 0.01) discard;
  gl_FragColor = vec4(texel.rgb / texel.a, texel.a);
  #include <colorspace_fragment>
}`,
  depthTest: true,
  depthWrite: true,
  transparent: true,
  toneMapped: false
})
const compositeMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  compositeMaterial
)
compositeMesh.frustumCulled = false
compositeScene.add(compositeMesh)

/**
 * Copies a viewport render target onto the bound destination at a paper
 * draw-order depth, clipped to the viewport's `VPCLIP` boundary.
 *
 * The copy is pixel-for-pixel, so the caller must leave the full-destination
 * GL viewport active and restrict the area with the scissor. Paper fragments
 * in front of `ndcZ` stay visible; earlier paper is covered. Transparent
 * target pixels leave the paper untouched.
 *
 * @param renderer - Destination WebGL renderer.
 * @param target - Model pass drawn by {@link actrRenderToViewportTarget}.
 * @param ndcZ - Paper NDC depth from {@link actrPaperDrawOrderNdcZ}.
 * @param paperCamera - Paper-space camera used to project `clipPolygon`.
 * @param clipPolygon - Paper-space clip boundary, when the viewport has one.
 */
export function actrCompositeViewportRenderTarget(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  ndcZ: number,
  paperCamera: THREE.Camera,
  clipPolygon?: ReadonlyArray<{ x: number; y: number }>
): void {
  compositeMaterial.uniforms.ndcZ!.value = ndcZ
  compositeMaterial.uniforms.map!.value = target.texture

  const previousAutoClear = renderer.autoClear
  renderer.autoClear = false
  try {
    // The stencil test must sit on the composite quad: the model pass went to
    // the offscreen target, which has no stencil buffer.
    actrWithPaperClipStencil(
      renderer,
      paperCamera,
      clipPolygon,
      () => renderer.render(compositeScene, compositeCamera),
      compositeScene
    )
  } finally {
    renderer.autoClear = previousAutoClear
    compositeMaterial.uniforms.map!.value = null
  }
}
