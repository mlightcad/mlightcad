import type { AcDbMeshDisplay, AcDbMeshLighting } from '@mlightcad/data-model'
import * as THREE from 'three'

import {
  getMaterialMetadata,
  setMaterialMetadata
} from './AcTrMaterialMetadata.js'

/** Lighting models that require scene lights and vertex normals. */
export type AcTrLitMeshLighting = Exclude<AcDbMeshLighting, 'none'>

const MESH_LIGHTING_KEY = 'meshLighting'
const MESH_SPECULAR_KEY = 'meshSpecular'

const GOOCH_VERTEX_SHADER = /* glsl */ `
#include <common>
#include <color_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec3 vNormal;
void main() {
  #include <color_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <clipping_planes_vertex>
  vNormal = normalize(normalMatrix * normal);
}
`

const GOOCH_FRAGMENT_SHADER = /* glsl */ `
#include <common>
#include <color_pars_fragment>
#include <clipping_planes_pars_fragment>
uniform vec3 u_color;
uniform float opacity;
varying vec3 vNormal;
void main() {
  #include <clipping_planes_fragment>
  vec3 base = u_color;
  #ifdef USE_COLOR
    base *= vColor.rgb;
  #endif
  vec3 normal = normalize(vNormal);
  if (!gl_FrontFacing) normal = -normal;
  // View-space key light: Conceptual / Gooch ignores scene lights.
  vec3 lightDir = normalize(vec3(0.35, 0.55, 0.75));
  float ndotl = dot(normal, lightDir);
  vec3 cool = vec3(0.0, 0.0, 0.55) + 0.25 * base;
  vec3 warm = vec3(0.3, 0.3, 0.0) + 0.25 * base;
  vec3 shaded = mix(cool, warm, ndotl * 0.5 + 0.5);
  gl_FragColor = vec4(shaded, opacity);
  #include <colorspace_fragment>
}
`

/**
 * True when the material is a shaded-mesh Phong / Gooch / gray material.
 */
export function actrIsLitMeshMaterial(
  material: THREE.Material | undefined
): boolean {
  if (!material) return false
  const lighting = material.userData[MESH_LIGHTING_KEY]
  return lighting === 'phong' || lighting === 'gooch' || lighting === 'gray'
}

/**
 * Lighting model stored on a shaded mesh material, if any.
 */
export function actrGetLitMeshLighting(
  material: THREE.Material
): AcTrLitMeshLighting | undefined {
  const lighting = material.userData[MESH_LIGHTING_KEY]
  if (lighting === 'phong' || lighting === 'gooch' || lighting === 'gray') {
    return lighting
  }
  return undefined
}

/**
 * Builds a DoubleSide lit material for a shaded triangle mesh.
 *
 * Colour / ByLayer metadata is copied from the 2D fill cache entry so later
 * layer rebinds can still find the style-cache id.
 */
export function actrCreateLitMeshMaterial(
  source: THREE.Material,
  display: Pick<AcDbMeshDisplay, 'lighting' | 'specular'>,
  options?: { vertexColors?: boolean; color?: number }
): THREE.Material {
  const lighting: AcTrLitMeshLighting =
    display.lighting === 'none' ? 'phong' : display.lighting
  const vertexColors =
    options?.vertexColors ??
    getMaterialMetadata(source).usesVertexColors === true
  const sourceColor =
    options?.color ??
    ('color' in source && source.color instanceof THREE.Color
      ? source.color.getHex()
      : 0xffffff)
  const color =
    lighting === 'gray' ? actrGrayscaleRgb(sourceColor) : sourceColor

  const material =
    lighting === 'gooch'
      ? createGoochMaterial(color, vertexColors)
      : createPhongMaterial(color, vertexColors, display.specular === true)

  material.side = THREE.DoubleSide
  material.polygonOffset = false
  material.polygonOffsetFactor = 0
  material.polygonOffsetUnits = 0
  material.depthTest = true
  copyMaterialAppearance(source, material)
  material.userData[MESH_LIGHTING_KEY] = lighting
  material.userData[MESH_SPECULAR_KEY] = display.specular === true
  return material
}

/**
 * Rebuilds a lit mesh material after a ByLayer cache swap would otherwise
 * replace it with an unlit `MeshBasicMaterial`.
 */
export function actrRelightMeshMaterial(
  current: THREE.Material,
  next: THREE.Material
): THREE.Material {
  const lighting = actrGetLitMeshLighting(current) ?? 'phong'
  const specular = current.userData[MESH_SPECULAR_KEY] === true
  const vertexColors = getMaterialMetadata(next).usesVertexColors === true
  const color =
    'color' in next && next.color instanceof THREE.Color
      ? next.color.getHex()
      : 0xffffff
  return actrCreateLitMeshMaterial(
    next,
    { lighting, specular },
    { vertexColors, color }
  )
}

/**
 * Converts packed RGB vertex colours to Rec. 709 grayscale in place.
 */
export function actrGrayscaleVertexColors(
  geometry: THREE.BufferGeometry
): void {
  const color = geometry.getAttribute('color') as
    | THREE.BufferAttribute
    | undefined
  if (!color) return
  for (let i = 0; i < color.count; i++) {
    const rgb = actrGrayscaleRgb(
      (Math.round(color.getX(i) * 255) << 16) |
        (Math.round(color.getY(i) * 255) << 8) |
        Math.round(color.getZ(i) * 255)
    )
    color.setXYZ(
      i,
      ((rgb >> 16) & 255) / 255,
      ((rgb >> 8) & 255) / 255,
      (rgb & 255) / 255
    )
  }
  color.needsUpdate = true
}

function createPhongMaterial(
  color: number,
  vertexColors: boolean,
  specular: boolean
): THREE.MeshPhongMaterial {
  return new THREE.MeshPhongMaterial({
    color: vertexColors ? 0xffffff : color,
    vertexColors,
    shininess: specular ? 80 : 18,
    specular: specular ? 0x444444 : 0x111111,
    side: THREE.DoubleSide
  })
}

function createGoochMaterial(
  color: number,
  vertexColors: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      u_color: { value: new THREE.Color(vertexColors ? 0xffffff : color) },
      opacity: { value: 1 }
    },
    vertexShader: GOOCH_VERTEX_SHADER,
    fragmentShader: GOOCH_FRAGMENT_SHADER,
    vertexColors,
    side: THREE.DoubleSide,
    lights: false,
    clipping: true
  })
}

function copyMaterialAppearance(
  source: THREE.Material,
  target: THREE.Material
): void {
  const metadata = { ...getMaterialMetadata(source) }
  setMaterialMetadata(target, metadata)
  target.transparent = source.transparent
  target.opacity = source.opacity
  target.depthWrite = source.depthWrite
  if (target instanceof THREE.ShaderMaterial) {
    target.uniforms.opacity.value = source.opacity
  }
}

/**
 * Converts packed RGB to Rec. 709 grayscale, returned as packed RGB.
 */
export function actrGrayscaleRgb(rgb: number): number {
  const r = (rgb >> 16) & 255
  const g = (rgb >> 8) & 255
  const b = rgb & 255
  const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)
  return (y << 16) | (y << 8) | y
}
