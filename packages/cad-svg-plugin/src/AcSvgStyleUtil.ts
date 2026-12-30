import {
  type AcDbDatabase,
  AcGiContext,
  AcGiLineTypePatternElement,
  AcGiLineWeight,
  AcGiSubEntityTraits
} from '@mlightcad/data-model'

/**
 * Drawn length of an AutoCAD zero-length dash ("dot") in SVG stroke-dasharray.
 *
 * SVG cannot paint a true zero on-phase; use the same short mark as
 * pdf-renderer / three-renderer instead of the old 0.5*scale stand-in.
 */
const AC_SVG_LINETYPE_DOT_LENGTH = 0.005

/** Runtime style options passed from {@link AcSvgRenderer}. */
export interface AcSvgStyleContext {
  ltscale: number
  celtscale: number
  /** Canvas / export background (24-bit RGB). Used for ACI 7 solid hatches. */
  backgroundColor: number
  /** Resolved foreground colour for ACI 7 linework (24-bit RGB). */
  foregroundColor: number
  /**
   * Plot object lineweights. When false, strokes are device hairlines.
   * Export enables this for AutoCAD plot parity (independent of LWDISPLAY).
   */
  showLineWeight: boolean
  /** Drawing database for ByLayer lineweight lookup. */
  database?: AcDbDatabase
}

export type AcSvgPrimitiveKind = 'line' | 'fill' | 'text' | 'point'

/**
 * Converts entity traits and export context into SVG presentation attributes.
 */
export class AcSvgStyleUtil {
  static rgbToHex(rgb: number): string {
    const r = (rgb >> 16) & 0xff
    const g = (rgb >> 8) & 0xff
    const b = rgb & 0xff
    return `#${r.toString(16).padStart(2, '0')}${g
      .toString(16)
      .padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
  }

  static resolveRgb(
    traits: AcGiSubEntityTraits,
    ctx: AcSvgStyleContext,
    kind: AcSvgPrimitiveKind
  ): number {
    if (traits.isBackgroundFill) {
      return ctx.backgroundColor
    }
    if (
      kind === 'fill' &&
      traits.color.isForeground &&
      this.isSolidBackgroundHatch(traits)
    ) {
      return ctx.backgroundColor
    }
    return AcGiContext.fromBackgroundColor(
      ctx.backgroundColor
    ).resolveSubEntityTraitsRgb(traits)
  }

  static strokeAttributes(
    traits: AcGiSubEntityTraits,
    ctx: AcSvgStyleContext
  ): Record<string, string> {
    const color = this.rgbToHex(this.resolveRgb(traits, ctx, 'line'))
    const attrs: Record<string, string> = {
      stroke: color,
      fill: 'none'
    }

    if (!ctx.showLineWeight) {
      // Plot lineweights off: 1 device-pixel hairlines.
      attrs['stroke-width'] = '1'
      attrs['vector-effect'] = 'non-scaling-stroke'
    } else {
      const width = this.resolveStrokeWidth(traits.lineWeight, traits, ctx)
      if (width != null) {
        attrs['stroke-width'] = String(width)
      }
    }

    const opacity = this.resolveOpacity(traits)
    if (opacity != null && opacity < 1) {
      attrs['stroke-opacity'] = String(opacity)
    }

    const dashes = this.strokeDashes(traits, ctx)
    if (dashes) {
      attrs['stroke-dasharray'] = dashes.segments.join(' ')
      if (dashes.phase) {
        attrs['stroke-dashoffset'] = String(dashes.phase)
      }
    }

    return attrs
  }

  /**
   * True when the linetype has only gaps. Such a line is invisible, as in the
   * viewer. Gaps with text or shapes do not count: they are not exported, and
   * without them nothing would be left of the line.
   */
  static isHiddenLine(
    traits: AcGiSubEntityTraits,
    ctx: AcSvgStyleContext
  ): boolean {
    const pattern = traits.lineType.pattern
    if (!pattern || pattern.length === 0) {
      return false
    }
    const scale = ctx.ltscale * ctx.celtscale * traits.lineTypeScale
    return pattern.every(element => {
      const length = element.elementLength * scale
      return !isTextOrShape(element) && length < 0 && Number.isFinite(length)
    })
  }

  static fillAttributes(
    traits: AcGiSubEntityTraits,
    ctx: AcSvgStyleContext
  ): Record<string, string> {
    const color = this.rgbToHex(this.resolveRgb(traits, ctx, 'fill'))
    const attrs: Record<string, string> = {
      fill: color,
      stroke: 'none'
    }

    const opacity = this.resolveOpacity(traits)
    if (opacity != null && opacity < 1) {
      attrs['fill-opacity'] = String(opacity)
    }

    return attrs
  }

  static textAttributes(
    traits: AcGiSubEntityTraits,
    ctx: AcSvgStyleContext
  ): Record<string, string> {
    const color = this.rgbToHex(this.resolveRgb(traits, ctx, 'text'))
    const attrs: Record<string, string> = {
      fill: color,
      stroke: 'none'
    }

    const opacity = this.resolveOpacity(traits)
    if (opacity != null && opacity < 1) {
      attrs['fill-opacity'] = String(opacity)
    }

    return attrs
  }

  static pointAttributes(
    traits: AcGiSubEntityTraits,
    ctx: AcSvgStyleContext
  ): Record<string, string> {
    return this.textAttributes(traits, ctx)
  }

  static formatAttributes(attrs: Record<string, string>): string {
    return Object.entries(attrs)
      .map(([key, value]) => `${key}="${escapeAttr(value)}"`)
      .join(' ')
  }

  static tag(
    name: string,
    attrs: Record<string, string>,
    inner?: string
  ): string {
    const attrStr = this.formatAttributes(attrs)
    if (inner == null) {
      return `<${name} ${attrStr}/>`
    }
    return `<${name} ${attrStr}>${inner}</${name}>`
  }

  private static isSolidBackgroundHatch(traits: AcGiSubEntityTraits): boolean {
    if ((traits.drawOrder ?? 0) >= 0) {
      return false
    }
    const style = traits.fillType
    if (style.gradient) {
      return false
    }
    return !style.definitionLines || style.definitionLines.length === 0
  }

  private static resolveStrokeWidth(
    lineWeight: AcGiLineWeight,
    traits: AcGiSubEntityTraits,
    ctx: AcSvgStyleContext
  ): number | null {
    if (lineWeight === AcGiLineWeight.ByLayer) {
      const layerName = traits.layer
      const layer =
        layerName && ctx.database
          ? ctx.database.tables.layerTable.getAt(layerName)
          : undefined
      if (layer?.lineWeight == null) {
        return null
      }
      return this.resolveStrokeWidth(layer.lineWeight, traits, {
        ...ctx,
        // Avoid re-entering ByLayer if the layer itself is ByLayer.
        database: undefined
      })
    }
    if (
      lineWeight === AcGiLineWeight.ByLineWeightDefault ||
      lineWeight === AcGiLineWeight.ByBlock ||
      lineWeight === AcGiLineWeight.ByDIPs
    ) {
      return 0.25
    }
    if (lineWeight < 0) {
      return null
    }
    // AutoCAD lineweights are absolute hundredths of a millimetre.
    return Math.max(0, lineWeight / 100)
  }

  /**
   * Maps {@link AcCmTransparency} to SVG opacity in `[0, 1]`.
   *
   * `AcCmTransparency.alpha` is 0–255 and only meaningful when the method is
   * `ByAlpha`. ByLayer / ByBlock leave opacity unset (fully opaque).
   *
   * Fully clear (`alpha === 0`) is also left unset: the Three.js viewer does
   * not apply entity transparency to line materials yet, and some DWGs mark
   * visible dimension linework / arrows as `0x02000000` (ByAlpha clear).
   * Honoring that literally made dimension lines and SOLID arrows vanish from
   * SVG while still visible on canvas.
   */
  private static resolveOpacity(traits: AcGiSubEntityTraits): number | null {
    const transparency = traits.transparency as
      | {
          alpha?: number
          isByAlpha?: boolean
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
    ctx: AcSvgStyleContext
  ): { segments: number[]; phase: number } | undefined {
    const pattern = traits.lineType.pattern
    if (!pattern || pattern.length === 0) {
      return undefined
    }

    const scale = ctx.ltscale * ctx.celtscale * traits.lineTypeScale
    return this.patternToDashes(pattern, scale)
  }

  /**
   * Converts a pattern to a dash array. SVG reads the array as dash, gap,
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

    for (const element of pattern) {
      const { elementLength } = element
      // The line is not drawn where its text or shape sits.
      const isComplex = isTextOrShape(element)
      // AutoCAD "dot" is length 0. Keep a short mark without the old
      // 0.5*scale stand-in (that turned DOT*/DIVIDE* into short dashes).
      const isDot = !isComplex && Math.abs(elementLength) < 1e-9
      const length = isDot
        ? AC_SVG_LINETYPE_DOT_LENGTH
        : Math.abs(elementLength * scale)
      // Dashes have even indices in the array, gaps have odd ones.
      const parity = isComplex || (!isDot && elementLength < 0) ? 1 : 0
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
      phase: leadingGap && totals[0] + totals[1] - leadingGap
    }
  }
}

/**
 * True when the element is a real text or shape. LibreDWG also sets flags on
 * the plain dashes of BORDER2, DASHDOTX2 and DASHEDX2, and older versions
 * swapped the flag with the shape number. Same rules as in three-renderer.
 */
function isTextOrShape(element: AcGiLineTypePatternElement): boolean {
  const { elementTypeFlag = 0, shapeNumber = 0, text } = element
  const swapped =
    shapeNumber > 0 &&
    shapeNumber < 8 &&
    (elementTypeFlag === 0 || elementTypeFlag >= 16)
  const flag = swapped ? shapeNumber : elementTypeFlag
  if (flag & 2) {
    return !!text
  }
  return (flag & 4) !== 0 && (swapped ? elementTypeFlag : shapeNumber) !== 0
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
}
