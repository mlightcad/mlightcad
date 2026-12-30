import * as THREE from 'three'

import { AcTrDefaultLighting } from '../src/viewport/AcTrDefaultLighting'

describe('AcTrDefaultLighting', () => {
  it('starts disabled and follows the camera when enabled', () => {
    const scene = new THREE.Scene()
    const lighting = new AcTrDefaultLighting()
    lighting.addTo(scene)

    expect(lighting.key.visible).toBe(false)
    lighting.setEnabled(true)
    expect(lighting.ambient.visible).toBe(true)

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
    camera.position.set(0, 0, 5)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    lighting.followCamera(camera)

    expect(lighting.key.position.z).toBeGreaterThan(camera.position.z - 1)
    expect(scene.children).toContain(lighting.key)
    expect(scene.children).toContain(lighting.fill)
  })
})
