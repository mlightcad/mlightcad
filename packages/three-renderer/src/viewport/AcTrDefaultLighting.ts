import * as THREE from 'three'

/**
 * AutoCAD-like default viewport lighting: ambient fill plus two distant
 * lights that follow the camera so every face stays readable while orbiting.
 */
export class AcTrDefaultLighting {
  readonly ambient = new THREE.AmbientLight(0xffffff, 0.42)
  readonly key = new THREE.DirectionalLight(0xffffff, 0.9)
  readonly fill = new THREE.DirectionalLight(0xffffff, 0.38)

  private readonly _keyOffset = new THREE.Vector3()
  private readonly _fillOffset = new THREE.Vector3()
  private readonly _direction = new THREE.Vector3()
  private readonly _right = new THREE.Vector3()
  private readonly _up = new THREE.Vector3()

  constructor() {
    this.key.target.name = 'AcTrDefaultKeyTarget'
    this.fill.target.name = 'AcTrDefaultFillTarget'
    this.setEnabled(false)
  }

  /**
   * Adds the lights and their targets to `scene` if they are not already
   * parented.
   */
  addTo(scene: THREE.Scene): void {
    if (this.ambient.parent !== scene) scene.add(this.ambient)
    if (this.key.parent !== scene) scene.add(this.key)
    if (this.fill.parent !== scene) scene.add(this.fill)
    if (this.key.target.parent !== scene) scene.add(this.key.target)
    if (this.fill.target.parent !== scene) scene.add(this.fill.target)
  }

  /**
   * Shows or hides default lighting. Wireframe styles keep the lights off so
   * unlit 2D materials stay unchanged.
   */
  setEnabled(enabled: boolean): void {
    this.ambient.visible = enabled
    this.key.visible = enabled
    this.fill.visible = enabled
  }

  /**
   * Places both directional lights relative to the current camera.
   */
  followCamera(camera: THREE.Camera): void {
    camera.getWorldDirection(this._direction)
    this._up.copy(camera.up).normalize()
    this._right.crossVectors(this._direction, this._up)
    if (this._right.lengthSq() < 1e-8) {
      this._right.set(1, 0, 0)
    } else {
      this._right.normalize()
    }

    this._keyOffset
      .copy(this._right)
      .multiplyScalar(0.45)
      .addScaledVector(this._up, 0.7)
      .addScaledVector(this._direction, -0.55)
    this._fillOffset
      .copy(this._right)
      .multiplyScalar(-0.65)
      .addScaledVector(this._up, 0.2)
      .addScaledVector(this._direction, -0.35)

    this.key.position.copy(camera.position).add(this._keyOffset)
    this.key.target.position.copy(camera.position).add(this._direction)
    this.fill.position.copy(camera.position).add(this._fillOffset)
    this.fill.target.position.copy(camera.position).add(this._direction)
    this.key.target.updateMatrixWorld()
    this.fill.target.updateMatrixWorld()
  }
}
