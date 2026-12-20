import * as THREE from 'three'

type StencilMaterial = THREE.Material & {
  stencilWrite: boolean
  stencilFunc: THREE.StencilFunc
  stencilRef: number
  stencilFuncMask: number
  stencilFail: THREE.StencilOp
  stencilZFail: THREE.StencilOp
  stencilZPass: THREE.StencilOp
}

interface StencilSnapshot {
  material: StencilMaterial
  stencilWrite: boolean
  stencilFunc: THREE.StencilFunc
  stencilRef: number
  stencilFuncMask: number
  stencilFail: THREE.StencilOp
  stencilZFail: THREE.StencilOp
  stencilZPass: THREE.StencilOp
}

/**
 * Draws `draw` clipped to a paper-space polygon.
 *
 * The polygon is written into the stencil buffer with `paperCamera`, then
 * model content is painted only where the stencil is set. Falls back to an
 * unclipped draw when the polygon is missing or degenerate.
 */
export function actrWithPaperClipStencil(
  renderer: THREE.WebGLRenderer,
  paperCamera: THREE.Camera,
  clipPolygon: ReadonlyArray<{ x: number; y: number }> | undefined,
  draw: () => void,
  modelScene?: THREE.Object3D
): void {
  if (!clipPolygon || clipPolygon.length < 3) {
    draw()
    return
  }

  const mask = createClipMask(clipPolygon)
  const previousAutoClear = renderer.autoClear
  renderer.autoClear = false
  // Callers must leave the paper-camera GL viewport active so the clip
  // polygon lands in the same framebuffer pixels as the later model pass.
  renderer.clearStencil()
  renderer.render(mask.scene, paperCamera)

  const snapshots = modelScene ? enableStencilEqual(modelScene) : []
  try {
    draw()
  } finally {
    restoreStencil(snapshots)
    renderer.autoClear = previousAutoClear
    mask.geometry.dispose()
    mask.material.dispose()
  }
}

function createClipMask(clipPolygon: ReadonlyArray<{ x: number; y: number }>): {
  scene: THREE.Scene
  geometry: THREE.ShapeGeometry
  material: THREE.MeshBasicMaterial
} {
  const shape = new THREE.Shape()
  shape.moveTo(clipPolygon[0].x, clipPolygon[0].y)
  for (let i = 1; i < clipPolygon.length; i++) {
    shape.lineTo(clipPolygon[i].x, clipPolygon[i].y)
  }
  shape.closePath()
  const geometry = new THREE.ShapeGeometry(shape)
  const material = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilRef: 1,
    stencilFuncMask: 0xff,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.ReplaceStencilOp
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(mesh)
  return { scene, geometry, material }
}

function enableStencilEqual(scene: THREE.Object3D): StencilSnapshot[] {
  const snapshots: StencilSnapshot[] = []
  // One material instance can appear on several traversed objects.
  // Shared-geometry batches expose `.material` on the parent and reuse
  // that instance on the instanced drawable or fat-line children.
  // Snapshot each instance once: a later visit would capture the
  // already-clipped stencil state, and restore would write that clipped
  // state back after the paper pass. Model space then keeps
  // EqualStencilFunc and hides every batched slot that shared the
  // material (makeall-plus.dwg layout → Model).
  const seen = new Set<StencilMaterial>()
  scene.traverse(object => {
    const material = (object as THREE.Mesh).material
    if (!material) return
    const list = Array.isArray(material) ? material : [material]
    for (const item of list) {
      const stencil = item as StencilMaterial
      if (typeof stencil.stencilWrite !== 'boolean') continue
      if (seen.has(stencil)) continue
      seen.add(stencil)
      snapshots.push({
        material: stencil,
        stencilWrite: stencil.stencilWrite,
        stencilFunc: stencil.stencilFunc,
        stencilRef: stencil.stencilRef,
        stencilFuncMask: stencil.stencilFuncMask,
        stencilFail: stencil.stencilFail,
        stencilZFail: stencil.stencilZFail,
        stencilZPass: stencil.stencilZPass
      })
      stencil.stencilWrite = true
      stencil.stencilFunc = THREE.EqualStencilFunc
      stencil.stencilRef = 1
      stencil.stencilFuncMask = 0xff
      stencil.stencilFail = THREE.KeepStencilOp
      stencil.stencilZFail = THREE.KeepStencilOp
      stencil.stencilZPass = THREE.KeepStencilOp
    }
  })
  return snapshots
}

function restoreStencil(snapshots: StencilSnapshot[]): void {
  for (const snapshot of snapshots) {
    const material = snapshot.material
    material.stencilWrite = snapshot.stencilWrite
    material.stencilFunc = snapshot.stencilFunc
    material.stencilRef = snapshot.stencilRef
    material.stencilFuncMask = snapshot.stencilFuncMask
    material.stencilFail = snapshot.stencilFail
    material.stencilZFail = snapshot.stencilZFail
    material.stencilZPass = snapshot.stencilZPass
  }
}
