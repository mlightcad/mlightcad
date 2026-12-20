import * as THREE from 'three'

import { acexHtmlWithPaperClipStencil } from '../src/AcExHtmlViewportClip'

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

describe('acexHtmlWithPaperClipStencil', () => {
  it('restores stencil state when parent and child share one material', () => {
    const material = new THREE.LineBasicMaterial({ color: 0xffffff })
    const original = stencilState(material)
    const parent = new THREE.Object3D() as THREE.Object3D & {
      material: THREE.Material
    }
    parent.material = material
    parent.add(new THREE.LineSegments(new THREE.BufferGeometry(), material))
    const scene = new THREE.Scene()
    scene.add(parent)

    let duringDraw: ReturnType<typeof stencilState> | undefined
    acexHtmlWithPaperClipStencil(
      createRenderer(),
      new THREE.OrthographicCamera(),
      clipPolygon,
      scene,
      () => {
        duringDraw = stencilState(material)
      }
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

    acexHtmlWithPaperClipStencil(
      createRenderer(),
      new THREE.OrthographicCamera(),
      clipPolygon,
      scene,
      () => undefined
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
      acexHtmlWithPaperClipStencil(
        createRenderer(),
        new THREE.OrthographicCamera(),
        clipPolygon,
        scene,
        () => {
          throw new Error('draw failed')
        }
      )
    ).toThrow('draw failed')
    expect(stencilState(material)).toEqual(original)
  })
})
