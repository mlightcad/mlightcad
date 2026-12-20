import * as THREE from 'three'

import { actrWithPaperClipStencil } from '../src/viewport/AcTrViewportClip'

const clipPolygon = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 0, y: 4 }
]

function createRenderer() {
  return {
    autoClear: true,
    clearStencil: jest.fn(),
    render: jest.fn()
  } as unknown as THREE.WebGLRenderer
}

function stencilState(material: THREE.Material) {
  return {
    stencilWrite: material.stencilWrite,
    stencilFunc: material.stencilFunc,
    stencilRef: material.stencilRef,
    stencilFuncMask: material.stencilFuncMask,
    stencilFail: material.stencilFail,
    stencilZFail: material.stencilZFail,
    stencilZPass: material.stencilZPass
  }
}

describe('actrWithPaperClipStencil', () => {
  it('restores stencil state when parent and child share one material', () => {
    const material = new THREE.LineBasicMaterial({ color: 0xffffff })
    const original = stencilState(material)
    const parent = new THREE.Object3D() as THREE.Object3D & {
      material: THREE.Material
    }
    parent.material = material
    const child = new THREE.LineSegments(new THREE.BufferGeometry(), material)
    parent.add(child)
    const scene = new THREE.Scene()
    scene.add(parent)

    const renderer = createRenderer()
    const camera = new THREE.OrthographicCamera()
    let duringDraw: ReturnType<typeof stencilState> | undefined

    actrWithPaperClipStencil(
      renderer,
      camera,
      clipPolygon,
      () => {
        duringDraw = stencilState(material)
      },
      scene
    )

    expect(duringDraw?.stencilWrite).toBe(true)
    expect(duringDraw?.stencilFunc).toBe(THREE.EqualStencilFunc)
    expect(duringDraw?.stencilRef).toBe(1)
    expect(stencilState(material)).toEqual(original)
  })

  it('restores unique materials after the clipped draw', () => {
    const material = new THREE.LineBasicMaterial({ color: 0xffffff })
    const original = stencilState(material)
    const lines = new THREE.LineSegments(new THREE.BufferGeometry(), material)
    const scene = new THREE.Scene()
    scene.add(lines)

    actrWithPaperClipStencil(
      createRenderer(),
      new THREE.OrthographicCamera(),
      clipPolygon,
      () => undefined,
      scene
    )

    expect(stencilState(material)).toEqual(original)
  })

  it('restores shared materials when the clipped draw throws', () => {
    const material = new THREE.MeshBasicMaterial()
    const original = stencilState(material)
    const parent = new THREE.Object3D() as THREE.Object3D & {
      material: THREE.Material
    }
    parent.material = material
    parent.add(new THREE.Mesh(new THREE.BufferGeometry(), material))
    const scene = new THREE.Scene()
    scene.add(parent)

    expect(() =>
      actrWithPaperClipStencil(
        createRenderer(),
        new THREE.OrthographicCamera(),
        clipPolygon,
        () => {
          throw new Error('draw failed')
        },
        scene
      )
    ).toThrow('draw failed')
    expect(stencilState(material)).toEqual(original)
  })
})
