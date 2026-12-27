import {
  acgiForegroundColorForBackground,
  AcGiSubEntityTraits
} from '@mlightcad/data-model'
import {
  actrApplyVertexColors,
  actrFillVertexColorRange,
  actrMaterialUsesVertexColors,
  AcTrRenderer,
  actrSetVertexColorBinding,
  getMaterialMetadata,
  getSceneDrawableUserData,
  hasByLayerBinding,
  setMaterialMetadata,
  syncStyleMaterialIdFromMaterials
} from '@mlightcad/three-renderer'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'

/**
 * Remaps layer metadata and material bindings when block contents inherit an INSERT layer.
 *
 * AutoCAD requires entities authored on layer "0" inside a block to inherit the INSERT's
 * layer for ByLayer traits. This mapper mutates drawable `userData.layerName` and rebinds
 * materials via the renderer style cache so subsequent layer-level style edits target the
 * correct material instances.
 */
export class AcTrInheritedLayerMaterialMapper {
  /** Recoloured block-template geometries, one per template and INSERT layer. */
  private readonly _layerGeometries = new WeakMap<
    THREE.BufferGeometry,
    Map<string, THREE.BufferGeometry>
  >()

  /**
   * @param getLayerTraits - Resolves live layer-table traits for an effective layer name.
   * @param renderer - Renderer used to rebind materials through the style cache.
   */
  constructor(
    private readonly getLayerTraits: (
      layerName: string
    ) => Partial<AcGiSubEntityTraits> | undefined,
    private readonly renderer: AcTrRenderer
  ) {}

  /**
   * Remaps materials for objects in a layer bucket after INSERT decomposition.
   *
   * @param objects - Root objects in the current layer bucket to traverse and remap.
   * @param sourceLayerName - Layer name found in the block definition before inheritance.
   * @param effectiveLayerName - Final layer name used by rendering and style updates.
   */
  remap(
    objects: THREE.Object3D[],
    sourceLayerName: string,
    effectiveLayerName: string
  ): void {
    // One bucket can hold >100k drawables that resolve to a few layers.
    const layerTraitsByName = new Map<
      string,
      Partial<AcGiSubEntityTraits> | undefined
    >()
    const resolveLayerTraits = (layerName: string) => {
      if (!layerTraitsByName.has(layerName)) {
        layerTraitsByName.set(layerName, this.getLayerTraits(layerName))
      }
      return layerTraitsByName.get(layerName)
    }
    for (const object of objects) {
      object.traverse(child => {
        const { authoredLayerName, layerName } = child.userData
        // Only layer-"0" (or the current source bucket) inherits INSERT traits.
        // Attributes/text on other layers must keep their own layer materials.
        if ((authoredLayerName ?? layerName) !== sourceLayerName) {
          return
        }
        // Nest resolution may have moved the child to the layer of an inner
        // INSERT already. That layer wins over the one of the outer INSERT.
        const insertLayerName =
          layerName === sourceLayerName ? effectiveLayerName : layerName
        if (insertLayerName === sourceLayerName) {
          return
        }
        child.userData.layerName = insertLayerName

        if (!('material' in child)) {
          return
        }

        const layerTraits = resolveLayerTraits(insertLayerName)
        const material = child.material
        if (Array.isArray(material)) {
          const materials = material as THREE.Material[]
          child.material = materials.map(entry => {
            if (!this.shouldRemap(entry, sourceLayerName)) {
              return entry
            }
            return (
              this.renderer.getLayerBoundMaterial(
                this.promoteLayerZeroByLayerColor(entry, sourceLayerName),
                insertLayerName,
                layerTraits
              ) ?? entry
            )
          })
          syncStyleMaterialIdFromMaterials(
            getSceneDrawableUserData(child),
            child.material as THREE.Material[]
          )
          this.applyVertexColorsForInsertInheritance(
            child,
            child.material as THREE.Material | THREE.Material[],
            insertLayerName,
            layerTraits
          )
          return
        }

        if (!this.shouldRemap(material as THREE.Material, sourceLayerName)) {
          return
        }

        const remappedMaterial = this.renderer.getLayerBoundMaterial(
          this.promoteLayerZeroByLayerColor(
            material as THREE.Material,
            sourceLayerName
          ),
          insertLayerName,
          layerTraits
        )
        if (!remappedMaterial) {
          return
        }
        child.material = remappedMaterial
        this.ensureDashDistances(child, remappedMaterial)
        syncStyleMaterialIdFromMaterials(
          getSceneDrawableUserData(child),
          remappedMaterial
        )
        this.applyVertexColorsForInsertInheritance(
          child,
          remappedMaterial,
          insertLayerName,
          layerTraits
        )
      })
    }
  }

  /**
   * A fat line of the block gets a dashed material when the INSERT layer has a
   * dash pattern. Dashes need distances along the line, which a line drawn
   * solid does not have yet.
   */
  private ensureDashDistances(
    drawable: THREE.Object3D,
    material: THREE.Material
  ): void {
    if (
      (material as LineMaterial).dashed === true &&
      drawable instanceof LineSegments2 &&
      !drawable.geometry.getAttribute('instanceDistanceStart')
    ) {
      drawable.computeLineDistances()
    }
  }

  /**
   * Vertex-colour materials keep a white tint; INSERT inheritance must rewrite
   * packed `color` attributes to the INSERT layer swatch (and stamp ByLayer /
   * foreground binding for later layer sync / switchbg).
   */
  private applyVertexColorsForInsertInheritance(
    drawable: THREE.Object3D,
    material: THREE.Material | THREE.Material[],
    layerName: string,
    layerTraits: Partial<AcGiSubEntityTraits> | undefined
  ): void {
    const materials = Array.isArray(material) ? material : [material]
    if (!materials.some(entry => actrMaterialUsesVertexColors(entry))) {
      return
    }
    if (
      !('geometry' in drawable) ||
      !((drawable as THREE.Mesh).geometry instanceof THREE.BufferGeometry)
    ) {
      return
    }
    const isForegroundColor = layerTraits?.color?.isForeground === true
    const rgb = isForegroundColor
      ? acgiForegroundColorForBackground(
          this.renderer.styleManager.currentBackgroundColor
        )
      : layerTraits?.color?.RGB
    if (typeof rgb !== 'number') {
      return
    }
    const mesh = drawable as THREE.Mesh
    if (getSceneDrawableUserData(mesh).sharesTemplateGeometry === true) {
      mesh.geometry = this.getLayerGeometry(mesh.geometry, layerName)
    }
    const geometry = mesh.geometry
    const colorAttr = geometry.getAttribute('color')
    if (colorAttr && 'count' in colorAttr && colorAttr.count > 0) {
      actrFillVertexColorRange(
        colorAttr as THREE.BufferAttribute,
        0,
        colorAttr.count,
        rgb
      )
    } else {
      actrApplyVertexColors(geometry, rgb)
    }
    actrSetVertexColorBinding(geometry, {
      isByLayerColor: true,
      isForeground: isForegroundColor
    })
  }

  /**
   * Returns a copy of a shared block-template geometry with its own `color`
   * attribute; all other buffers stay shared.
   *
   * INSERTs on other layers read the template, so an INSERT layer colour must
   * not be written into it. INSERTs on the same layer get the same copy, which
   * keeps them in one shared-geometry batch.
   */
  private getLayerGeometry(
    template: THREE.BufferGeometry,
    layerName: string
  ): THREE.BufferGeometry {
    let geometries = this._layerGeometries.get(template)
    if (!geometries) {
      geometries = new Map()
      this._layerGeometries.set(template, geometries)
    }
    const existing = geometries.get(layerName)
    if (existing) {
      return existing
    }

    const geometry =
      new (template.constructor as new () => THREE.BufferGeometry)()
    if (template instanceof THREE.InstancedBufferGeometry) {
      ;(geometry as THREE.InstancedBufferGeometry).instanceCount =
        template.instanceCount
    }
    for (const [name, attribute] of Object.entries(template.attributes)) {
      geometry.setAttribute(
        name,
        name === 'color' ? attribute.clone() : attribute
      )
    }
    geometry.setIndex(template.index)
    geometry.groups = template.groups
    geometry.boundingBox = template.boundingBox
    geometry.boundingSphere = template.boundingSphere
    geometry.userData = { ...template.userData }
    template.addEventListener('dispose', () => geometry.dispose())
    geometries.set(layerName, geometry)
    return geometry
  }

  /**
   * Whether a layer-0 block material should be rebound to the INSERT layer.
   *
   * With authored provenance the answer is exact: a ByLayer colour inherits, an
   * explicit colour (including ACI-7) does not. Without provenance the colour is
   * already resolved and looks explicit either way, so only a genuine ByLayer
   * `isByLayerColor` or a surviving ByLayer sibling trait may justify inheriting.
   *
   * @param material - Candidate material to evaluate for INSERT-layer rebinding.
   * @param sourceLayerName - Layer name from the block definition before inheritance.
   * @returns True when the material should be rebound to the INSERT layer.
   */
  private shouldRemap(
    material: THREE.Material,
    sourceLayerName: string
  ): boolean {
    const metadata = getMaterialMetadata(material)
    if (metadata.isByLayerColor === true) {
      return true
    }
    if (metadata.hasColorProvenance === true) {
      return false
    }
    if (sourceLayerName !== '0') {
      return false
    }
    // Legacy path: colour provenance was lost during conversion, so only other
    // ByLayer traits can justify inheriting — never the colour itself.
    return (
      metadata.isByLayerLineType === true ||
      metadata.isByLayerLineWeight === true ||
      metadata.isByLayerTransparency === true
    )
  }

  /**
   * Repairs layer-0 materials whose colour binding was dropped or resolved
   * before it could be recorded, while other ByLayer markers
   * (lineType/lineWeight/transparency) survived.
   *
   * An explicit colour must never be promoted. With `isColorByLayer` provenance
   * available an explicit ACI-7 reports `isByLayerColor === false` and is left
   * alone; an explicit absolute colour is likewise untouched. Without
   * provenance (older `data-model`), a layer-0 ByLayer colour and an explicit
   * ACI-7 both arrive as `false` + foreground, so the legacy promotion is
   * required — dropping it would stop layer-0 content from inheriting.
   *
   * @param material - Material whose ByLayer metadata may need normalization.
   * @param sourceLayerName - Source bucket layer name (typically `"0"`).
   * @returns The same material instance, possibly with patched metadata.
   */
  private promoteLayerZeroByLayerColor(
    material: THREE.Material,
    sourceLayerName: string
  ): THREE.Material {
    const metadata = getMaterialMetadata(material)
    if (metadata.isByLayerColor === false && metadata.isForeground !== true) {
      return material
    }
    // With authored provenance, `isByLayerColor === false` is authoritative: the
    // colour really is explicit (an ACI-7 frame inside a red layer must stay
    // white), so it must never be promoted.
    if (metadata.hasColorProvenance === true) {
      return material
    }
    if (
      sourceLayerName === '0' &&
      hasByLayerBinding(metadata) &&
      metadata.isByLayerColor !== true
    ) {
      setMaterialMetadata(material, { isByLayerColor: true })
    }
    return material
  }
}
