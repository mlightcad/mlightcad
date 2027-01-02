import { AcGiLineWeight, AcGiSubEntityTraits } from '@mlightcad/data-model'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'

import {
  isComplexPatternElement,
  normalizeComplexPatternElement
} from '../linetype/AcTrLineTypeWalker.js'
import { AcTrLinePatternShaders } from './AcTrLinePatternShaders.js'
import {
  ACTR_LWDEFAULT_HUNDREDTHS_MM,
  ACTR_LWDEFAULT_MM,
  actrLineWeightMmToPaperSpacePixels,
  actrLineWeightToModelSpacePixels,
  actrResolveLineWeightMm
} from './AcTrLineWeightUtil.js'
import { AcTrMaterialManager } from './AcTrMaterialManager.js'
import {
  getMaterialMetadata,
  setMaterialMetadata
} from './AcTrMaterialMetadata.js'

export interface AcTrLineMaterialOptions {
  basicMaterialOnly?: boolean
  /**
   * Antialiased screen-space strokes (Line2) even when lineweight is ByLayer
   * or lineweight display is off. Used by complex TEXT/SHAPE linetypes:
   * WebGL's 1px `GL_LINES` stay device pixels when zoomed and look stair-stepped.
   */
  fatLines?: boolean
  /**
   * Keep authored linewidth even when LWDISPLAY is off. Overlay markup
   * (`forceShowLineWeight`) uses this. Complex linetype strokes must leave
   * it unset so Hide Lineweight can thin them.
   */
  lockLineWeightDisplay?: boolean
  /**
   * When `false`, keep RGB on `material.color` even for plain
   * {@link THREE.LineBasicMaterial} (TEXT / SHX / point-symbol strokes).
   * Continuous GL_LINES leave this unset so many colours can share one
   * white vertex-colour material. Distinct from {@link basicMaterialOnly}:
   * LWDISPLAY-off also forces basic materials for continuous lines.
   */
  vertexColors?: boolean
  /**
   * Geometry the material must fit: `thin` is `THREE.LineSegments`, `fat` is
   * `LineSegments2`. Set only when a material is replaced on existing
   * geometry; when unset, the traits and LWDISPLAY choose.
   */
  lineGeometry?: 'thin' | 'fat'
}

/**
 * Material manager responsible for creating and caching all line materials.
 *
 * This class supports:
 * - Simple non-patterned lines (THREE.LineBasicMaterial)
 * - Patterned/dashed lines (custom shader materials)
 *
 * Materials are cached by computed keys. Each material also remembers:
 * - The CAD layer it belongs to
 * - Whether its certain property value (for example color or linetype) is ByLayer
 *
 * Layer updates then locate materials using these userData flags instead of
 * maintaining a separate layer → key mapping.
 */
export class AcTrLineMaterialManager extends AcTrMaterialManager<AcTrLineMaterialOptions> {
  /**
   * Builds a stable material key from traits.
   * Every key includes the effective layer so layer-scoped updates stay precise.
   */
  protected buildKey(
    traits: AcGiSubEntityTraits,
    options: AcTrLineMaterialOptions
  ): string {
    const effectiveWeight = this.resolveEffectiveLineWeight(traits)
    const lineWidth = this.resolveLineWidth(effectiveWeight)
    const mode = this.getMaterialMode(traits, options)
    const drawOrderSuffix = this.buildDrawOrderSuffix(traits)
    // Continuous GL_LINES share a white vertex-colour material; text/point
    // strokes (`basicMaterialOnly`) keep colour on the material like MText
    // fills (`useVertexColors: false`) so rematerialize still works.
    const colorKey = this.shouldUseVertexColors(traits, options)
      ? this.buildVertexColorKeySegment(traits)
      : this.buildKeyColorSegment(traits)
    const hairlineSuffix =
      (mode === 'fat' || mode === 'dashed') &&
      this.isHairlineLineWeight(effectiveWeight)
        ? '_hairline'
        : ''
    const fatSuffix = options.fatLines
      ? options.lockLineWeightDisplay
        ? '_aaline_lock'
        : '_aaline'
      : hairlineSuffix

    if (mode === 'shader' || mode === 'dashed') {
      return `${traits.layer}_${mode}_${traits.lineType.name}_${colorKey}_${traits.lineTypeScale}_${lineWidth}${hairlineSuffix}${drawOrderSuffix}`
    }

    return `${traits.layer}_${mode}_${colorKey}_${lineWidth}${fatSuffix}${drawOrderSuffix}`
  }

  /**
   * Continuous plain `LineBasicMaterial` strokes pack RGB in a vertex
   * `color` attribute. Explicit `vertexColors: false` (TEXT / SHX / point
   * glyphs) and fat / shader lines keep colour on the material instead.
   */
  private shouldUseVertexColors(
    traits: AcGiSubEntityTraits,
    options: AcTrLineMaterialOptions
  ): boolean {
    if (options.fatLines) {
      return false
    }
    if (options.vertexColors === false) {
      return false
    }
    // The dash shader takes its colour from the `u_color` uniform, so lines of
    // different colours cannot share a material.
    const mode = this.getMaterialMode(traits, options)
    if (mode === 'shader' || mode === 'dashed') {
      return false
    }
    if (options.vertexColors === true) {
      return true
    }
    // Default: any plain GL_LINES path uses vertex colours:
    // - LWDISPLAY-off continuous strokes (including layer rebinds that merge
    //   a concrete weight while display stays off)
    // - symbolic hairline weights while LWDISPLAY is on
    // - existing GL_LINES geometry that gets another material
    // TEXT / SHX / points pass `vertexColors: false` above.
    return mode === 'basic'
  }

  /** Returns true if the line has a dash pattern to draw. */
  private isPatternedLine(
    traits: AcGiSubEntityTraits,
    options: AcTrLineMaterialOptions
  ): boolean {
    if (options.fatLines) {
      return false
    }
    // Complex TEXT/SHAPE patterns still use the dash shader for their simple
    // dash/gap elements when {@link buildComplexLineTypeGeometry} declines
    // (density fallback). The shader skips complex elements itself.
    return !!(
      !options.basicMaterialOnly &&
      traits.lineType.pattern &&
      traits.lineType.pattern.length > 0
    )
  }

  /**
   * Kind of material to create. `basic` and `shader` draw `THREE.LineSegments`,
   * `fat` and `dashed` are {@link LineMaterial} and draw `LineSegments2`. On
   * the wrong geometry they draw nothing or a filled rectangle.
   */
  private getMaterialMode(
    traits: AcGiSubEntityTraits,
    options: AcTrLineMaterialOptions
  ): 'shader' | 'dashed' | 'basic' | 'fat' {
    if (options.fatLines) return 'fat'
    const { lineGeometry } = options
    if (this.isPatternedLine(traits, options)) {
      if (this.options.linePatternShaderBroken) {
        // `LineSegments` have no other way to show dashes: stay solid.
        return lineGeometry === 'thin' ? 'basic' : 'dashed'
      }
      return lineGeometry === 'fat' ? 'dashed' : 'shader'
    }
    if (lineGeometry) return lineGeometry === 'fat' ? 'fat' : 'basic'
    return this.prefersBasicLineMaterial(traits, options) ? 'basic' : 'fat'
  }

  /** A rebound line keeps its geometry, so it needs a material that fits it. */
  protected override keepDrawableKind(
    traits: AcGiSubEntityTraits & AcTrLineMaterialOptions,
    current: THREE.Material
  ): void {
    traits.lineGeometry =
      (current as LineMaterial).isLineMaterial === true ? 'fat' : 'thin'
  }

  /**
   * Whether solid strokes should stay on cheap `LineBasicMaterial`.
   *
   * Honours LWDISPLAY (`showLineWeight`). When display is on, unresolved
   * symbolic weights stay hairline.
   */
  private prefersBasicLineMaterial(
    traits: AcGiSubEntityTraits,
    options: AcTrLineMaterialOptions
  ): boolean {
    if (options.basicMaterialOnly) return true
    if (!this.options.showLineWeight) return true
    return this.isHairlineLineWeight(this.resolveEffectiveLineWeight(traits))
  }

  protected createMaterialImpl(
    traits: AcGiSubEntityTraits,
    options: AcTrLineMaterialOptions = {},
    layerColorRgb?: number
  ): THREE.Material {
    let material: THREE.Material
    const rgb = this.resolveMaterialRgb(traits, layerColorRgb)
    const effectiveWeight = this.resolveEffectiveLineWeight(traits)

    const scales = this.getLineTypeScales()
    const scale = scales.ltscale * scales.celtscale * traits.lineTypeScale

    const mode = this.getMaterialMode(traits, options)

    if (mode === 'dashed') {
      material = this.createDashedFatLineMaterial(
        traits,
        rgb,
        scale,
        effectiveWeight
      )
    } else if (mode === 'shader') {
      material = AcTrLinePatternShaders.createLineShaderMaterial(
        traits.lineType.pattern!,
        rgb,
        scale,
        this.options.viewportScaleUniform,
        this.options.cameraZoomUniform
      )
    } else if (mode === 'basic') {
      if (this.shouldUseVertexColors(traits, options)) {
        // Continuous GL_LINES: colour lives in the vertex `color` attribute
        // so many true colours share one batch material / draw call.
        material = new THREE.LineBasicMaterial({
          color: 0xffffff,
          vertexColors: true
        })
        setMaterialMetadata(material, { usesVertexColors: true })
      } else {
        // TEXT / SHX / point-symbol strokes: keep RGB on material.color so
        // rematerialize and ByLayer refresh can repaint without a packed
        // attribute (makeall-plus handle 51D ACI-1 red TEXT).
        material = new THREE.LineBasicMaterial({ color: rgb })
      }
    } else {
      const lineWeightPixels = this.resolveLineWidth(effectiveWeight)
      const lockLineWeightDisplay = options.lockLineWeightDisplay === true
      // A hairline on fat geometry stays one pixel wide in paper space too.
      const lineWeightMm =
        !lockLineWeightDisplay && this.isHairlineLineWeight(effectiveWeight)
          ? 0
          : this.resolveLineWeightMm(effectiveWeight)
      const fatLineMaterial = new LineMaterial({
        color: rgb,
        linewidth: this.displayLineWidth(
          lineWeightPixels,
          lockLineWeightDisplay
        )
      })
      fatLineMaterial.resolution.copy(this.options.resolution)
      setMaterialMetadata(fatLineMaterial, {
        lineWeightPixels,
        lineWeightMm,
        lockLineWeightDisplay
      })
      // Conversions can finish after the last paint's paper-space sync (worker
      // batches / progressive text). Apply the active layout scale here too,
      // otherwise these new materials keep model-space widths.
      this.applyRecordedPaperSpaceLineWeight(fatLineMaterial)
      material = fatLineMaterial
    }
    return material
  }

  protected hasByLayerKeyTraits(traits: AcGiSubEntityTraits): boolean {
    return (
      super.hasByLayerKeyTraits(traits) ||
      traits.lineWeight === AcGiLineWeight.ByLayer
    )
  }

  /**
   * Resolves ByLayer against the live layer table when a lookup is wired.
   * Other symbolic weights (DEFAULT / ByBlock / ByDIPs) stay symbolic so
   * {@link isHairlineLineWeight} can keep them on `LineBasicMaterial`.
   */
  private resolveEffectiveLineWeight(
    traits: AcGiSubEntityTraits
  ): AcGiLineWeight {
    if (traits.lineWeight !== AcGiLineWeight.ByLayer) {
      return traits.lineWeight
    }
    const layerWeight = this.options.resolveLayerLineWeight?.(traits.layer)
    return layerWeight ?? traits.lineWeight
  }

  /**
   * Whether this weight must stay on cheap `LineBasicMaterial` / GL_LINES.
   *
   * Symbolic weights (unresolved ByLayer / ByBlock / DEFAULT / ByDIPs) are
   * hairline in model space — AutoCAD's LWDEFAULT is 1 display pixel.
   * ByLayer that resolves to an absolute layer weight (e.g. colorwh
   * Viewports = 2.00 mm) must use fat geometry instead.
   * {@link AcGiLineWeight.LineWeight000} is AutoCAD's device hairline
   * (viewport frames) and must stay on GL_LINES too.
   */
  private isHairlineLineWeight(lineWeight: AcGiLineWeight): boolean {
    return lineWeight < 0 || lineWeight === AcGiLineWeight.LineWeight000
  }

  /**
   * Concrete hundredths-of-mm for fat-line width metadata only. DEFAULT /
   * ByBlock / ByDIPs map to LWDEFAULT; unresolved ByLayer stays symbolic.
   * Never used to choose basic vs fat.
   */
  private concreteLineWeight(lineWeight: AcGiLineWeight): AcGiLineWeight {
    if (
      lineWeight === AcGiLineWeight.ByLineWeightDefault ||
      lineWeight === AcGiLineWeight.ByDIPs ||
      lineWeight === AcGiLineWeight.ByBlock
    ) {
      return ACTR_LWDEFAULT_HUNDREDTHS_MM
    }
    return lineWeight
  }

  private resolveLineWidth(lineWeight: AcGiLineWeight): number {
    return actrLineWeightToModelSpacePixels(this.concreteLineWeight(lineWeight))
  }

  private resolveLineWeightMm(lineWeight: AcGiLineWeight): number {
    return (
      actrResolveLineWeightMm(this.concreteLineWeight(lineWeight)) ??
      ACTR_LWDEFAULT_MM
    )
  }

  /**
   * Builds a dashed {@link LineMaterial} for patterned lines when the GPU
   * cannot render the custom linetype shader on native `gl.LINES` (see
   * {@link AcTrStyleManagerOptions.linePatternShaderBroken}), or when a rebound
   * line already has fat geometry. The CAD pattern
   * is approximated as one dash (sum of pen-down segments) and one gap (sum of
   * pen-up segments), scaled by the active linetype scale.
   *
   * Element classification matches {@link AcTrLinePatternShaders}: real
   * TEXT/SHAPE elements are skipped, and a non-zero `elementTypeFlag` on an
   * ordinary dash or gap (LibreDWG stray flags on BORDER2 / DASHEDX2) does
   * not flip the sign.
   */
  private createDashedFatLineMaterial(
    traits: AcGiSubEntityTraits,
    rgb: number,
    scale: number,
    effectiveWeight: AcGiLineWeight = traits.lineWeight
  ): THREE.Material {
    let dashSize = 0
    let gapSize = 0
    for (const el of traits.lineType.pattern!) {
      if (isComplexPatternElement(normalizeComplexPatternElement(el))) {
        continue
      }
      const len = el.elementLength * scale
      // Zero-length AutoCAD dots consume no dash/gap budget on the healthy
      // shader path. On this LineMaterial approximation they cannot paint a
      // true point, so they are omitted from both sums; pure-dot patterns
      // fall through to the dashSize floor below.
      if (len > 0) dashSize += len
      else if (len < 0) gapSize += Math.abs(len)
    }
    if (dashSize === 0) dashSize = 0.5
    const lineWeightPixels = this.resolveLineWidth(effectiveWeight)
    // Same as solid fat lines: the dash shader on GL_LINES is one pixel wide.
    const lineWeightMm = this.isHairlineLineWeight(effectiveWeight)
      ? 0
      : this.resolveLineWeightMm(effectiveWeight)
    const dashedLineMaterial = new LineMaterial({
      color: rgb,
      linewidth: this.displayLineWidth(lineWeightPixels, false),
      dashed: true,
      dashSize,
      gapSize
    })
    dashedLineMaterial.resolution.copy(this.options.resolution)
    setMaterialMetadata(dashedLineMaterial, {
      lineWeightPixels,
      lineWeightMm,
      lockLineWeightDisplay: false
    })
    this.applyRecordedPaperSpaceLineWeight(dashedLineMaterial)
    return dashedLineMaterial
  }

  /**
   * Applies the active layout's recorded paper-space scale to a newly
   * created fat-line material. No-op in model space.
   */
  private applyRecordedPaperSpaceLineWeight(material: LineMaterial) {
    const paper = this.options.paperSpaceLineWeight
    if (!paper) return
    applyPaperSpaceLineWeightDisplay(
      material,
      paper.pixelsPerDrawingUnit,
      paper.mmPerDrawingUnit,
      paper.show
    )
  }

  /**
   * Refreshes fat-line widths for paper-space display (AutoCAD: widths scale
   * with zoom in layouts). Model space keeps fixed {@link lineWeightPixels}.
   *
   * @param pixelsPerDrawingUnit - Canvas pixels per paper drawing unit
   * @param mmPerDrawingUnit - 1 for mm paper, 25.4 for inch paper
   * @param show - Current LWDISPLAY flag
   */
  applyPaperSpaceLineWeights(
    pixelsPerDrawingUnit: number,
    mmPerDrawingUnit: number,
    show: boolean
  ) {
    Object.values(this.cache).forEach(material => {
      applyPaperSpaceLineWeightDisplay(
        material,
        pixelsPerDrawingUnit,
        mmPerDrawingUnit,
        show
      )
    })
  }

  /**
   * Applies the current LWDISPLAY flag to every cached {@link LineMaterial}.
   *
   * Geometry stays fat-line; only `linewidth` flips between hairline and the
   * authored weight so the status-bar toggle stays interactive.
   */
  applyShowLineWeight(show: boolean) {
    Object.values(this.cache).forEach(material => {
      applyLineWeightDisplay(material, show)
    })
  }

  updateResolution() {
    const resolution = this.options.resolution
    Object.values(this.cache).forEach(material => {
      if (material instanceof LineMaterial) {
        material.resolution.copy(resolution)
      }
    })
  }

  /**
   * Pixel linewidth stored on the material for the current LWDISPLAY state.
   */
  private displayLineWidth(
    lineWeightPixels: number,
    lockLineWeightDisplay: boolean
  ): number {
    if (lockLineWeightDisplay || this.options.showLineWeight) {
      return lineWeightPixels
    }
    return 1
  }

  //References https://knowledge.autodesk.com/support/autocad-lt/learn-explore/caas/CloudHelp/cloudhelp/2020/ENU/AutoCAD-LT/files/GUID-4323BBAD-2757-4E92-B2E4-E0E550BB37CB-htm.html
  private getLineTypeScales() {
    return {
      ltscale: this.options.ltscale || 1.0,
      celtscale: this.options.celtscale || 1.0
    }
  }
}

/**
 * Sets {@link LineMaterial.linewidth} from material metadata for LWDISPLAY.
 *
 * Shared by the style-manager cache and batch-owned material clones.
 *
 * @param material - Material that may carry {@link lineWeightPixels} metadata
 * @param show - Whether LWDISPLAY is currently on
 */
export function applyLineWeightDisplay(
  material: THREE.Material,
  show: boolean
): void {
  if (!(material instanceof LineMaterial)) return
  const metadata = getMaterialMetadata(material)
  if (metadata.lockLineWeightDisplay === true) return
  const pixels = metadata.lineWeightPixels
  if (pixels == null) return
  material.linewidth = show ? pixels : 1
}

/**
 * Sets paper-space {@link LineMaterial.linewidth} from absolute mm metadata.
 */
export function applyPaperSpaceLineWeightDisplay(
  material: THREE.Material,
  pixelsPerDrawingUnit: number,
  mmPerDrawingUnit: number,
  show: boolean
): void {
  if (!(material instanceof LineMaterial)) return
  const metadata = getMaterialMetadata(material)
  if (metadata.lockLineWeightDisplay === true) return
  if (!show) {
    material.linewidth = 1
    return
  }
  const mm = metadata.lineWeightMm
  if (mm == null || !(mm > 0)) {
    material.linewidth = metadata.lineWeightPixels ?? 1
    return
  }
  material.linewidth = actrLineWeightMmToPaperSpacePixels(
    mm,
    mmPerDrawingUnit,
    pixelsPerDrawingUnit
  )
}
