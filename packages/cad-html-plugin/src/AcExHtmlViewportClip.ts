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

/**
 * Paints `draw` clipped to a paper-space polygon in the offline HTML viewer.
 */
export function acexHtmlWithPaperClipStencil(
  renderer: THREE.WebGLRenderer,
  paperCamera: THREE.Camera,
  clipPolygon: ReadonlyArray<{ x: number; y: number }> | undefined,
  modelScene: THREE.Object3D,
  draw: () => void
): void {
  if (!clipPolygon || clipPolygon.length < 3) {
    draw()
    return
  }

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
    stencilZPass: THREE.ReplaceStencilOp
  })
  const maskScene = new THREE.Scene()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  maskScene.add(mesh)

  const previousAutoClear = renderer.autoClear
  renderer.autoClear = false
  // Callers must leave the paper-camera GL viewport active so the clip
  // polygon lands in the same framebuffer pixels as the later model pass.
  renderer.clearStencil()
  renderer.render(maskScene, paperCamera)

  const snapshots: Array<{
    material: StencilMaterial
    stencilWrite: boolean
    stencilFunc: THREE.StencilFunc
    stencilRef: number
    stencilFuncMask: number
    stencilFail: THREE.StencilOp
    stencilZFail: THREE.StencilOp
    stencilZPass: THREE.StencilOp
  }> = []
  // Same uniqueness rule as the live viewer: one material instance can
  // appear on more than one traversed object. Snapshot it once,
  // otherwise restore writes the clipped EqualStencilFunc state back
  // after the paper pass.
  const seen = new Set<StencilMaterial>()
  modelScene.traverse(object => {
    const current = (object as THREE.Mesh).material
    if (!current) return
    const list = Array.isArray(current) ? current : [current]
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

  try {
    draw()
  } finally {
    for (const snapshot of snapshots) {
      snapshot.material.stencilWrite = snapshot.stencilWrite
      snapshot.material.stencilFunc = snapshot.stencilFunc
      snapshot.material.stencilRef = snapshot.stencilRef
      snapshot.material.stencilFuncMask = snapshot.stencilFuncMask
      snapshot.material.stencilFail = snapshot.stencilFail
      snapshot.material.stencilZFail = snapshot.stencilZFail
      snapshot.material.stencilZPass = snapshot.stencilZPass
    }
    renderer.autoClear = previousAutoClear
    geometry.dispose()
    material.dispose()
  }
}
