import {
  type AcDbDatabase,
  type AcDbEntity,
  AcDbMText,
  AcDbText
} from '@mlightcad/data-model'

import { normalizeFontNameKey } from './AcApTextStyleFontPreload.js'

/** Engine kind used by the missing-font replacement list. */
export type AcApMissingFontType = 'shx' | 'mesh'

/** Optional catalog / loaded-face lookups for {@link acapInferMissingFontType}. */
export interface AcApInferMissingFontTypeOptions {
  /** Drawing whose styles and text reveal SHX vs TrueType usage. */
  database?: AcDbDatabase
  /** Catalog type when the face is listed in `fonts.json`. */
  catalogType?: (fontName: string) => AcApMissingFontType | undefined
  /** Type of an already loaded face. */
  loadedType?: (fontName: string) => AcApMissingFontType | undefined
  /**
   * Name-only inference (extension or catalog cache) used when the face is
   * not loaded. Typically {@link FontManager.inferFontTypeFromName}.
   */
  inferFromName?: (fontName: string) => AcApMissingFontType | undefined
}

const CJK_CHAR = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/

/** Inline MTEXT font spec: `\fFace|b0|i0|c134|p49;` or `\Fgbeitc,gbcbig|c134;`. */
const MTEXT_FONT_SPEC = /\\[Ff]([^;\\]+)/g

/**
 * Infers whether a missing drawing font is SHX or mesh (TrueType/OpenType).
 *
 * Missing faces are usually absent from the hosted catalog, so a catalog-only
 * lookup returns `undefined` and the replacement list falls back to every
 * font. Drawing context is enough for a reliable guess in typical DWGs:
 *
 * - `.shx` / `.ttf` extensions, catalog hits, and loaded faces win first
 * - Big Fonts and primaries paired with a Big Font are SHX
 * - AutoCAD TrueType styles leave the font file empty; the loader then
 *   fills `fileName` with the style name (`Standard`, `Annotative`)
 * - CJK text without a Big Font, CJK face names, and MTEXT `|b|i|p`
 *   TrueType descriptors indicate mesh
 *
 * @param fontName - Missing font as reported by the renderer
 * @param options - Catalog lookups and the current drawing
 * @returns `'shx'`, `'mesh'`, or `undefined` when still unknown
 */
export function acapInferMissingFontType(
  fontName: string,
  options: AcApInferMissingFontTypeOptions = {}
): AcApMissingFontType | undefined {
  const raw = fontName.trim()
  if (!raw) return undefined

  const fromExtension = fontTypeFromExtension(raw)
  if (fromExtension) return fromExtension

  const fromCatalog =
    options.catalogType?.(raw) ??
    options.inferFromName?.(raw) ??
    options.loadedType?.(raw)
  if (fromCatalog) return fromCatalog

  const database = options.database
  if (!database) {
    return CJK_CHAR.test(raw) ? 'mesh' : undefined
  }

  const key = normalizeFontNameKey(raw)
  if (!key) return undefined

  const drawing = collectDrawingFontEvidence(database)
  if (drawing.bigFonts.has(key) || drawing.shxPrimaries.has(key)) {
    return 'shx'
  }
  if (drawing.shapeFonts.has(key) || drawing.inlineShx.has(key)) {
    return 'shx'
  }
  if (drawing.inlineMesh.has(key) || drawing.emptyTrueTypeNames.has(key)) {
    return 'mesh'
  }
  if (CJK_CHAR.test(raw) || drawing.cjkWithoutBigFont.has(key)) {
    return 'mesh'
  }
  return undefined
}

function fontTypeFromExtension(
  fontName: string
): AcApMissingFontType | undefined {
  const lower = fontName.trim().toLowerCase()
  if (lower.endsWith('.shx')) return 'shx'
  if (
    lower.endsWith('.ttf') ||
    lower.endsWith('.otf') ||
    lower.endsWith('.woff') ||
    lower.endsWith('.woff2')
  ) {
    return 'mesh'
  }
  return undefined
}

interface DrawingFontEvidence {
  bigFonts: Set<string>
  shxPrimaries: Set<string>
  shapeFonts: Set<string>
  emptyTrueTypeNames: Set<string>
  inlineMesh: Set<string>
  inlineShx: Set<string>
  cjkWithoutBigFont: Set<string>
}

function collectDrawingFontEvidence(
  database: AcDbDatabase
): DrawingFontEvidence {
  const evidence: DrawingFontEvidence = {
    bigFonts: new Set(),
    shxPrimaries: new Set(),
    shapeFonts: new Set(),
    emptyTrueTypeNames: new Set(),
    inlineMesh: new Set(),
    inlineShx: new Set(),
    cjkWithoutBigFont: new Set()
  }

  const styleHasBigFont = new Map<string, boolean>()
  const styleFontKey = new Map<string, string>()

  try {
    for (const record of database.tables.textStyleTable.newIterator()) {
      const fontKey = normalizeFontNameKey(record.fileName ?? '')
      const bigKey = normalizeFontNameKey(record.bigFontFileName ?? '')
      const styleKey = (record.name ?? '').trim().toLowerCase()
      if (styleKey) {
        styleFontKey.set(styleKey, fontKey)
        styleHasBigFont.set(styleKey, !!bigKey)
      }
      if (bigKey) evidence.bigFonts.add(bigKey)
      if (record.isShapeFile && fontKey) evidence.shapeFonts.add(fontKey)
      if (fontKey && bigKey) evidence.shxPrimaries.add(fontKey)
      // Empty group 3 is the DWG TrueType convention; data-model then
      // copies the style name into fileName.
      if (fontKey && !bigKey && styleKey && fontKey === styleKey) {
        evidence.emptyTrueTypeNames.add(fontKey)
      }
    }
  } catch {
    // Style table may be unavailable on a partially opened drawing.
  }

  try {
    for (const block of database.tables.blockTable.newIterator()) {
      for (const entity of block.newIterator()) {
        collectEntityFontEvidence(
          entity,
          evidence,
          styleHasBigFont,
          styleFontKey
        )
      }
    }
  } catch {
    // Keep style-table evidence when entity iteration fails.
  }

  return evidence
}

function collectEntityFontEvidence(
  entity: AcDbEntity,
  evidence: DrawingFontEvidence,
  styleHasBigFont: Map<string, boolean>,
  styleFontKey: Map<string, string>
) {
  if (entity instanceof AcDbMText) {
    collectMTextInlineFonts(entity.contents ?? '', evidence)
    noteCjkUsage(
      entity.styleName,
      entity.contents ?? '',
      evidence,
      styleHasBigFont,
      styleFontKey
    )
    return
  }
  if (entity instanceof AcDbText) {
    noteCjkUsage(
      entity.styleName,
      entity.textString ?? '',
      evidence,
      styleHasBigFont,
      styleFontKey
    )
  }
}

function collectMTextInlineFonts(
  contents: string,
  evidence: DrawingFontEvidence
) {
  if (!contents) return
  MTEXT_FONT_SPEC.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = MTEXT_FONT_SPEC.exec(contents))) {
    const spec = match[1] ?? ''
    const pipe = spec.indexOf('|')
    const faces = (pipe >= 0 ? spec.slice(0, pipe) : spec).split(',')
    const params = pipe >= 0 ? spec.slice(pipe).toLowerCase() : ''
    const primary = normalizeFontNameKey(faces[0] ?? '')
    const big = normalizeFontNameKey(faces[1] ?? '')
    // `|b|i|p` are Windows TrueType descriptors; SHX specs omit them.
    const trueType =
      params.includes('|b') || params.includes('|i') || params.includes('|p')
    if (trueType && primary) evidence.inlineMesh.add(primary)
    if (big) {
      evidence.inlineShx.add(big)
      if (primary) evidence.inlineShx.add(primary)
    }
  }
}

function noteCjkUsage(
  styleName: string | undefined,
  text: string,
  evidence: DrawingFontEvidence,
  styleHasBigFont: Map<string, boolean>,
  styleFontKey: Map<string, string>
) {
  if (!text || !CJK_CHAR.test(text)) return
  const styleKey = (styleName ?? '').trim().toLowerCase()
  if (!styleKey || styleHasBigFont.get(styleKey)) return
  const fontKey = styleFontKey.get(styleKey)
  if (fontKey) evidence.cjkWithoutBigFont.add(fontKey)
}
