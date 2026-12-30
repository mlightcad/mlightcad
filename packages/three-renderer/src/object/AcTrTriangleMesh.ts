import {
  acdbResolveMeshDisplay,
  AcGiSubEntityTraits
} from '@mlightcad/data-model'
import * as THREE from 'three'

import type { AcTrDrawMode } from '../draw/AcTrDrawMode.js'
import { AcTrRenderContext } from '../renderer/AcTrRenderContext.js'
import { getMaterialMetadata } from '../style/AcTrMaterialMetadata.js'
import {
  actrCreateLitMeshMaterial,
  actrGrayscaleVertexColors
} from '../style/AcTrMeshLighting.js'
import { getSceneDrawableUserData } from '../util/AcTrObjectUserData.js'
import { actrStampGeometryVertexColors } from '../util/AcTrVertexColorUtil.js'
import { AcTrEntity } from './AcTrEntity.js'

/**
 * Indexed triangle mesh for SubD MESH (and similar) entities.
 *
 * Positions stay in double precision until they are rebased around the mesh
 * AABB centre so GPU float32 buffers keep local precision. The drawable never
 * enters the flat 2D batches, whose draw-order stacking would distort true 3D
 * depth; {@link AcTrBatchedGroup} packs it into depth-preserving ones instead.
 *
 * Shaded visual styles use lit materials and vertex normals. When the draw
 * context has no shaded style (unit tests, missing database), the mesh keeps
 * the unlit fill material.
 */
export class AcTrTriangleMesh extends AcTrEntity {
  constructor(
    positions: Float64Array,
    indices: Uint32Array,
    traits: AcGiSubEntityTraits,
    context: AcTrRenderContext
  ) {
    super(context)

    if (
      positions.length === 0 ||
      positions.length % 3 !== 0 ||
      indices.length === 0 ||
      indices.length % 3 !== 0
    ) {
      throw new RangeError('Triangle mesh requires XYZ vertices and triangles')
    }

    const vertexCount = positions.length / 3
    for (const index of indices) {
      if (index >= vertexCount) {
        throw new RangeError('Triangle mesh index is outside the vertex array')
      }
    }

    const box = new THREE.Box3()
    const point = new THREE.Vector3()
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]!
      const y = positions[i + 1]!
      const z = positions[i + 2]!
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new RangeError('Triangle mesh positions must be finite')
      }
      box.expandByPoint(point.set(x, y, z))
    }

    const localOrigin = box.getCenter(new THREE.Vector3())

    const localPositions = new Float32Array(positions.length)
    for (let i = 0; i < positions.length; i += 3) {
      localPositions[i] = positions[i]! - localOrigin.x
      localPositions[i + 1] = positions[i + 1]! - localOrigin.y
      localPositions[i + 2] = positions[i + 2]! - localOrigin.z
    }

    let geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(localPositions, 3)
    )
    // Copy indices so later mutation of the caller's buffer cannot corrupt GPU
    // state.
    geometry.setIndex(new THREE.BufferAttribute(indices.slice(), 1))

    const fillTraits = {
      ...traits,
      fillType: {
        solidFill: true,
        patternAngle: 0,
        definitionLines: []
      }
    }
    // Resolve colour / ByLayer metadata through the fill cache, then keep a
    // private DoubleSide clone. Cache entries stay FrontSide for 2D fills;
    // mutating them would cull the back faces of closed or mirrored meshes.
    // {@link AcTrBatchedGroup} re-adapts DoubleSide clones when a layer rebind
    // swaps in a cache material so ByLayer colour updates keep working.
    const fillMaterial = this.styleManager.getFillMaterial(fillTraits)
    actrStampGeometryVertexColors(
      geometry,
      fillTraits,
      fillMaterial,
      this.styleManager.currentBackgroundColor
    )

    // Helpers expect a renderer-like `{ context }` or a database, not the
    // context object itself.
    const display = acdbResolveMeshDisplay({ context })
    let material: THREE.Material
    if (display.lighting !== 'none') {
      if (display.faceQuality === 'flat') {
        geometry = geometry.toNonIndexed()
      }
      geometry.computeVertexNormals()
      const vertexColors =
        getMaterialMetadata(fillMaterial).usesVertexColors === true ||
        geometry.getAttribute('color') != null
      if (display.lighting === 'gray') {
        actrGrayscaleVertexColors(geometry)
      }
      material = actrCreateLitMeshMaterial(fillMaterial, display, {
        vertexColors
      })
    } else {
      material = fillMaterial.clone()
      material.side = THREE.DoubleSide
      material.polygonOffset = false
      material.polygonOffsetFactor = 0
      material.polygonOffsetUnits = 0
      material.depthTest = true
    }

    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()

    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.copy(localOrigin)
    const drawableUserData = getSceneDrawableUserData(mesh)
    drawableUserData.styleMaterialId = fillMaterial.id
    drawableUserData.depthPreservingMesh = true
    this.add(mesh)
    this.wcsBbox = box
    this.finalizeLeafDrawables()
  }

  // Generic 2D batches use entity draw order; AcTrBatchedGroup handles this
  // marked leaf through its depth-preserving 3D mesh batch instead.
  override resolveDrawMode(): AcTrDrawMode {
    return 'unbatch'
  }
}
