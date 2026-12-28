import {
  AcDbDatabase,
  AcGiContext,
  AcGiLineTypePatternElement,
  AcGiLineWeight,
  AcGiSubEntityTraits
} from '@mlightcad/data-model'

import {
  acPdfResolveLineWeightMm,
  type AcPdfResolveLineWeightOptions
} from '../AcPdfLineWeight.js'
import {
  AC_PDF_LINETYPE_DOT_LENGTH,
  isComplexLineType,
  isComplexPatternElement,
  normalizeComplexPattern
} from '../linetype/AcPdfLineTypeStroker.js'
import {
  AcPdfFillStyle,
  AcPdfStrokeStyle,
  rgbFromPacked
} from './AcPdfStyle.js'

/** Runtime style options passed from {@link AcPdfRenderer}. */
export interface AcPdfStyleContext {
  ltscale: number
  celtscale: number
  /** 24-bit RGB canvas / export background. */
  backgroundColor: number
  /** Resolved foreground colour for ACI 7 linework (24-bit RGB). */
  foregroundColor: number
  /**
   * When true, object lineweights are plotted (AutoCAD "Plot object
   * lineweights"). Independent of on-screen LWDISPLAY.
   */
  showLineWeight: boolean
  /** Drawing INSUNITS code (used only for Scale Lineweights drawing units). */
  insunits: number
  /** Optional ByLayer / ByBlock / LWDEFAULT resolution for stroke widths. */
  lineWeightResolve?: AcPdfResolveLineWeightOptions
  /**
   * When true (AutoCAD Scale Lineweights), store widths in drawing units
   * derived from paper/INSUNITS so the page CTM scales them. When false
   * (default), store absolute millimetres for paint-time conversion.
   */
  scaleLineweights?: boolean
  /**
   * Millimetres per drawing unit when {@link scaleLineweights} is on.
   * Layout inch paper → 25.4; mm paper / metric INSUNITS → 1.
   */
  mmPerDrawingUnit?: number
  /** Drawing database for ByLayer lineweight lookup. */
  database?: AcDbDatabase
}

export type AcPdfPrimitiveKind = 'line' | 'fill' | 'text' | 'point'

/**
 * Converts entity traits and export context into PDF stroke/fill styles.
 */
export class AcPdfStyleUtil {
  static resolveRgb(
    traits: AcGiSubEntityTraits,
    ctx: AcPdfStyleContext,
    _kind: AcPdfPrimitiveKind
  ): number {
    if (traits.isBackgroundFill) {
      return ctx.backgroundColor
    }
    return AcGiContext.fromBackgroundColor(
      ctx.backgroundColor
    ).resolveSubEntityTraitsRgb(traits)
  }

  /** Whether a primitive on layer 0 takes its colour from an enclosing block. */
  static inheritsLayerColor(traits: AcGiSubEntityTraits): boolean {
    return (
      !traits.isBackgroundFill &&
      (traits.layer || '0') === '0' &&
      (traits.isColorByLayer ?? traits.color.isByLayer) === true
    )
  }

  static strokeStyle(
    traits: AcGiSubEntityTraits,
    ctx: AcPdfStyleContext
  ): AcPdfStrokeStyle {
    const packed = this.contrastAgainstPaper(
      this.resolveRgb(traits, ctx, 'line'),
      ctx
    )
    const opacity = this.resolveOpacity(traits)
    // When plot lineweights are off, emit a true PDF hairline (`0 w`) and
    // skip the page minimum stroke floor. That floor only keeps zero-width
    // CAD strokes visible when lineweights are enabled but resolve to 0.
    const style: AcPdfStrokeStyle = ctx.showLineWeight
      ? this.resolvePlotStroke(
          traits.lineWeight,
          ctx,
          rgbFromPacked(packed),
          opacity ?? 1,
          traits
        )
      : {
          rgb: rgbFromPacked(packed),
          opacity: opacity ?? 1,
          lineWidth: 0,
          exactWidth: true
        }
    const dashes = this.strokeDashes(traits, ctx)
    if (dashes) {
      style.dashArray = dashes.segments
      style.dashPhase = dashes.phase
    }
    if (this.inheritsLayerColor(traits)) {
      style.inheritsLayerColor = true
    }
    return style
  }

  /**
   * True when the linetype has only gaps. Such a line is invisible, as in the
   * viewer. Text and shapes still have to be drawn, so check this for lines
   * only. LibreDWG stray flags on ordinary gaps do not count as text/shape.
   */
  static isHiddenLine(
    traits: AcGiSubEntityTraits,
    ctx: AcPdfStyleContext
  ): boolean {
    const pattern = normalizeComplexPattern(traits.lineType.pattern)
    if (!pattern || pattern.length === 0) {
      return false
    }
    const scale = ctx.ltscale * ctx.celtscale * traits.lineTypeScale
    return pattern.every(element => {
      if (isComplexPatternElement(element)) {
        return false
      }
      const length = element.elementLength * scale
      return length < 0 && Number.isFinite(length)
    })
  }

  static fillStyle(
    traits: AcGiSubEntityTraits,
    ctx: AcPdfStyleContext
  ): AcPdfFillStyle {
    // Wipeouts must match the paper exactly — skip contrastAgainstPaper.
    if (traits.isBackgroundFill) {
      return {
        rgb: rgbFromPacked(ctx.backgroundColor),
        opacity: this.resolveOpacity(traits) ?? 1,
        paper: true
      }
    }
    const packed = this.contrastAgainstPaper(
      this.resolveRgb(traits, ctx, 'fill'),
      ctx
    )
    const opacity = this.resolveOpacity(traits)
    const style: AcPdfFillStyle = {
      rgb: rgbFromPacked(packed),
      opacity: opacity ?? 1
    }
    if (this.inheritsLayerColor(traits)) {
      style.inheritsLayerColor = true
    }
    return style
  }

  static pointStyle(
    traits: AcGiSubEntityTraits,
    ctx: AcPdfStyleContext
  ): AcPdfFillStyle {
    const packed = this.contrastAgainstPaper(
      this.resolveRgb(traits, ctx, 'point'),
      ctx
    )
    const opacity = this.resolveOpacity(traits)
    const style: AcPdfFillStyle = {
      rgb: rgbFromPacked(packed),
      opacity: opacity ?? 1
    }
    if (this.inheritsLayerColor(traits)) {
      style.inheritsLayerColor = true
    }
    return style
  }

  /**
   * True-colour white (and ACI 7) geometry on white paper would otherwise
   * vanish. Hatches use the same contrast as strokes: AutoCAD plots ACI 7
   * as foreground, and the Three.js viewer inverts hatch-tier ACI 7 so it
   * stays visible against both light and dark canvases.
   *
   * Also used for MTEXT inline / vector glyph colours: the viewer rematerializes
   * ACI 7 as canvas-foreground white on a dark UI, and those baked whites must
   * flip to the PDF paper foreground or the glyphs disappear.
   */
  static contrastAgainstPaper(packed: number, ctx: AcPdfStyleContext): number {
    const paper = ctx.backgroundColor
    const dr = ((packed >> 16) & 0xff) - ((paper >> 16) & 0xff)
    const dg = ((packed >> 8) & 0xff) - ((paper >> 8) & 0xff)
    const db = (packed & 0xff) - (paper & 0xff)
    if (dr * dr + dg * dg + db * db < 40 * 40) {
      return ctx.foregroundColor
    }
    return packed
  }

  /** Contrasts an already-resolved `{r,g,b}` swatch against the paper. */
  static contrastRgb(
    rgb: { r: number; g: number; b: number },
    ctx: AcPdfStyleContext
  ): { r: number; g: number; b: number } {
    const packed =
      (Math.round(rgb.r * 255) << 16) |
      (Math.round(rgb.g * 255) << 8) |
      Math.round(rgb.b * 255)
    return rgbFromPacked(this.contrastAgainstPaper(packed, ctx))
  }

  /**
   * Builds a stroke style whose width is either absolute millimetres
   * (default AutoCAD plot) or scaled drawing units (Scale Lineweights).
   */
  private static resolvePlotStroke(
    lineWeight: AcGiLineWeight,
    ctx: AcPdfStyleContext,
    rgb: { r: number; g: number; b: number },
    opacity: number,
    traits?: AcGiSubEntityTraits
  ): AcPdfStrokeStyle {
    const resolve = { ...(ctx.lineWeightResolve ?? {}) }
    if (
      resolve.layerWeight == null &&
      lineWeight === AcGiLineWeight.ByLayer &&
      traits?.layer &&
      ctx.database
    ) {
      const layer = ctx.database.tables.layerTable.getAt(traits.layer)
      if (layer?.lineWeight != null) {
        resolve.layerWeight = layer.lineWeight
      }
    }
    const mm = acPdfResolveLineWeightMm(lineWeight, resolve)
    if (mm == null || mm <= 0) {
      // Unresolved / weight 0 → device hairline; skip the min-stroke floor.
      return { rgb, opacity, lineWidth: 0, exactWidth: true }
    }
    if (ctx.scaleLineweights) {
      const perUnit = ctx.mmPerDrawingUnit ?? 1
      return {
        rgb,
        opacity,
        lineWidth: mm / Math.max(perUnit, 1e-12)
      }
    }
    return {
      rgb,
      opacity,
      lineWidth: mm,
      absoluteMm: true
    }
  }

  /**
   * True when traits request a fully clear solid fill used only for hit-testing
   * (missing IMAGE / OLE frames via `acdbDrawImageFrame`).
   *
   * Strokes still treat alpha 0 as opaque so dimension linework stays visible;
   * fills must not — emitting them paints opaque black rectangles on white
   * paper after {@link AcPdfStyleUtil.contrastAgainstPaper}.
   */
  static isClearPickOnlySolidFill(traits: AcGiSubEntityTraits): boolean {
    if (traits.isBackgroundFill) {
      return false
    }
    if (!traits.fillType?.solidFill) {
      return false
    }
    const transparency = traits.transparency as
      | {
          isClear?: boolean
          isByAlpha?: boolean
          alpha?: number
        }
      | undefined
    if (!transparency) {
      return false
    }
    if (typeof transparency.isClear === 'boolean') {
      return transparency.isClear
    }
    return (
      transparency.isByAlpha === true &&
      typeof transparency.alpha === 'number' &&
      transparency.alpha === 0
    )
  }

  /**
   * Maps {@link AcCmTransparency} to PDF opacity in `[0, 1]`.
   *
   * `AcCmTransparency.alpha` is 0–255 and only meaningful when the method is
   * `ByAlpha`. ByLayer / ByBlock leave opacity unset (fully opaque).
   *
   * Fully clear (`alpha === 0` / `isClear`) is also left unset: the Three.js
   * viewer does not apply entity transparency to materials yet, and some DWGs
   * mark visible FORMAT/dimension linework as `0x02000000` (ByAlpha clear).
   * Honoring that literally made dimensions vanish from PDF while still
   * visible on canvas.
   */
  private static resolveOpacity(traits: AcGiSubEntityTraits): number | null {
    const transparency = traits.transparency as
      | {
          alpha?: number
          isByAlpha?: boolean
          isByLayer?: boolean
          method?: number
        }
      | undefined
    if (!transparency?.isByAlpha) {
      return null
    }
    const alpha = transparency.alpha
    if (alpha == null || Number.isNaN(alpha) || alpha <= 0) {
      return null
    }
    return Math.min(1, Math.max(0, alpha / 255))
  }

  private static strokeDashes(
    traits: AcGiSubEntityTraits,
    ctx: AcPdfStyleContext
  ): { segments: number[]; phase: number } | undefined {
    const pattern = traits.lineType.pattern
    if (!pattern || pattern.length === 0 || isComplexLineType(pattern)) {
      return undefined
    }
    const scale = ctx.ltscale * ctx.celtscale * traits.lineTypeScale
    return this.patternToDashes(pattern, scale)
  }

  /**
   * Converts a pattern to a dash array. PDF reads the array as dash, gap,
   * dash, gap... and repeats it, so neighbours of the same kind are added up
   * and the array always has an even length. A gap before the first dash goes
   * to the end of the array, and `phase` makes the line start with it. Returns
   * undefined (solid line) when no dash or no gap is left; for lines with gaps
   * only see {@link isHiddenLine}.
   */
  private static patternToDashes(
    pattern: AcGiLineTypePatternElement[],
    scale: number
  ): { segments: number[]; phase: number } | undefined {
    const segments: number[] = []
    // Drawn and empty length of one repeat.
    const totals = [0, 0]
    let leadingGap = 0
    for (const { elementLength } of pattern) {
      // AutoCAD "dot" is length 0. PDF dash arrays cannot paint a true zero
      // on-phase, so use the same short mark as hatch/walkLineType instead of
      // the old 0.5*scale stand-in (that turned DOT*/DIVIDE* into short dashes).
      const isDot = Math.abs(elementLength) < 1e-9
      const length = isDot
        ? AC_PDF_LINETYPE_DOT_LENGTH
        : Math.abs(elementLength * scale)
      // Dashes have even indices in the array, gaps have odd ones.
      const parity = !isDot && elementLength < 0 ? 1 : 0
      totals[parity] += length
      if (segments.length % 2 === parity) {
        segments.push(length)
      } else if (segments.length === 0) {
        leadingGap += length
      } else {
        segments[segments.length - 1] += length
      }
    }
    if (!totals.every(total => total > 0 && Number.isFinite(total))) {
      return undefined
    }
    if (segments.length % 2 === 1) {
      segments.push(0)
    }
    segments[segments.length - 1] += leadingGap
    return {
      segments,
      // Start just inside the gap: on its very edge, rounding can leave a trace
      // of the dash before it, and round caps paint that as a dot.
      phase: leadingGap && totals[0] + totals[1] - leadingGap * 0.999
    }
  }
}
