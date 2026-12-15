import { AcGiLineTypePatternElement } from '@mlightcad/data-model'
import * as THREE from 'three'

import {
  isComplexPatternElement,
  normalizeComplexPatternElement
} from '../linetype/index.js'

export class AcTrLinePatternShaders {
  /**
   * Creates line shader by given pattern.
   * Note: remember to call line.computeLineDistances() in order to make it work!
   */
  static createLineShaderMaterial(
    pattern: AcGiLineTypePatternElement[],
    color: number,
    scale: number,
    viewportScaleUniform: number,
    cameraZoomUniform: { value: number }
  ): THREE.Material {
    let totalLength = 0.0

    const ltypeElementLenArr: number[] = []
    for (let i = 0; i < pattern.length; i++) {
      // TEXT/SHAPE elements are expanded by `buildComplexLineTypeGeometry`.
      // Skip them here. Density fallback also uses this shader: glyphs are
      // omitted and the remaining dash/gap cycle is shorter than AutoCAD's.
      const normalized = normalizeComplexPatternElement(pattern[i])
      if (isComplexPatternElement(normalized)) {
        continue
      }
      // AutoCAD "dot" is elementLength 0: a pen-down mark that consumes no
      // along-line distance. Keep 0 in the pattern bag — substituting a fixed
      // world dash (previously 0.5) turned DOT*/DIVIDE* into short dashes and
      // inflated patternLength so the real dots never lined up (#728 hatch
      // counterpart). The fragment shader gives zeros a ~1px hit window.
      const len = pattern[i].elementLength * scale
      ltypeElementLenArr.push(len)
      totalLength += Math.abs(len)
    }

    if (ltypeElementLenArr.length === 0) {
      ltypeElementLenArr.push(1)
      totalLength = 1
    }

    return this.createLineShaderMaterialFromScaledPattern(
      ltypeElementLenArr,
      totalLength,
      color,
      viewportScaleUniform,
      cameraZoomUniform
    )
  }

  /**
   * Creates a linetype shader from pre-scaled pattern values.
   * Used by HTML export playback where pattern uniforms are serialized directly.
   */
  static createLineShaderMaterialFromScaledPattern(
    pattern: number[],
    patternLength: number,
    color: number,
    viewportScaleUniform: number,
    cameraZoomUniform: { value: number }
  ): THREE.Material {
    const uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.common,
      {
        pattern: { value: pattern },
        patternLength: { value: patternLength },
        u_color: { value: new THREE.Color(color) }
      }
    ])

    uniforms.u_viewportScale = { value: viewportScaleUniform }
    uniforms.u_cameraZoom = cameraZoomUniform

    const vertexShader = /*glsl*/ `
            attribute float lineDistance;
            varying float vLineDistance;

            #include <clipping_planes_pars_vertex>

            void main() {
                vLineDistance = lineDistance;

                #include <begin_vertex>
                #include <project_vertex>
                #include <clipping_planes_vertex>
            }`

    const fragmentShader = /*glsl*/ `
            precision highp float;

            uniform mat4 modelMatrix;
            uniform vec3 diffuse;
            uniform vec3 u_color;
            uniform float opacity;
            uniform float pattern[${pattern.length}];
            uniform float patternLength;
            uniform float u_viewportScale;
            uniform float u_cameraZoom;
            varying float vLineDistance;

            #include <clipping_planes_pars_fragment>

            vec2 getWorldScale() {
                return vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
            }

            void main() {

                #include <clipping_planes_fragment>

                // When zoomed out to a certain extent, it is displayed as a solid line.
                if(patternLength * u_viewportScale * u_cameraZoom/1.5 < 1.0){
                    gl_FragColor = vec4(u_color, opacity);
                    #include <colorspace_fragment>
                    return;
                }

                // Ortho top-view: ~1.5 CSS pixels in world units along the stroke.
                // Used only as the hittable window for AutoCAD zero-length dots —
                // real dash/gap lengths stay exact (same idea as hatch #728).
                float pixelSize = 1.5 / max(u_cameraZoom, 1e-6);
                float period = max(patternLength * u_viewportScale, pixelSize);
                float pos = mod(vLineDistance, period);
                float sum = 0.0;

                for ( int i = 0; i < ${pattern.length}; i++ ) {
                    float raw = pattern[i];
                    float segLen = abs(raw) * u_viewportScale;
                    bool isDot = abs(raw) < 1e-8;
                    float hitWindow = isDot ? pixelSize : segLen;
                    if ( pos <= sum + hitWindow ) {
                        if ( raw > 0.0 || isDot ) {
                            gl_FragColor = vec4(u_color, opacity);
                            #include <colorspace_fragment>
                            return;
                        }
                        discard;
                    }
                    sum += segLen;
                }
                discard;
            }`

    return new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      clipping: true
    })
  }
}
