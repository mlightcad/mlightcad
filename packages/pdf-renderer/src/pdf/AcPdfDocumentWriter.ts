import { AcGeBox2d, AcGeMatrix3d } from '@mlightcad/data-model'
import { PDFDocument, PDFImage } from 'pdf-lib'

import {
  type AcPdfEntity,
  acPdfSortEntitiesByDrawOrder
} from '../renderer/AcPdfEntity.js'
import type { AcPdfInheritedLayerColors } from '../renderer/AcPdfInheritedLayerColor.js'
import type { AcPdfColorMode } from '../renderer/AcPdfStyle.js'
import { acPdfRevealFrozenLayersForOcg } from '../viewport/AcPdfLayerVisibility.js'
import type { AcPdfFormRegistry } from './AcPdfContentWriter.js'
import { AcPdfContentWriter } from './AcPdfContentWriter.js'
import type { AcPdfFontManager } from './AcPdfFontManager.js'
import { acPdfLayoutSheetIntersectsContent } from './AcPdfLayoutPlot.js'
import { AcPdfOcgManager } from './AcPdfOcgManager.js'
import {
  type AcPdfFrameMode,
  type AcPdfPageLayout,
  type AcPdfPageLayoutInput,
  computeFitToLayoutPaper,
  computeLayoutPlotPage,
  computePageLayout,
  layoutPlotDrawingToPageMatrix,
  PDF_MIN_STROKE_PT,
  PDF_PAGE_PADDING_FRACTION,
  pdfCoordinateDecimals,
  pdfRebaseOrigin
} from './AcPdfPageLayout.js'

export interface AcPdfWriteOptions extends AcPdfPageLayoutInput {
  background: 'none' | number
  title?: string
  /**
   * Explicit WCS window for MediaBox / CTM. When set, wins over
   * {@link layoutPlot} (Model-tab page-setup paper must not replace a
   * headless / Display framing window).
   */
  fitBox?: {
    min: { x: number; y: number }
    max: { x: number; y: number }
  }
  /**
   * When set with {@link layoutPlot}, always Fit drawable extents onto the
   * page-setup sheet (AutoCAD Model-tab Fit to paper, or paper space plotted
   * to its extents). Pages without drawables keep the plain sheet. Skips the
   * 1:1 Layout CTM even when content happens to overlap the sheet rectangle
   * in drawing units — model space is not paper-space coordinates.
   */
  forceFitLayoutPaper?: boolean
  embedTextActualText?: boolean
  /**
   * Emit `/Entity` marked-content markers. Defaults to false — see
   * {@link AcPdfExportOptions.embedEntityMarkedContent}.
   */
  embedEntityMarkedContent?: boolean
  /**
   * Shared OCG manager used when painting several pages into one document,
   * so identical CAD layers resolve to a single OCG instead of being merged
   * afterwards by parsing finished page bytes.
   */
  ocg?: AcPdfOcgManager
  /**
   * Globally frozen layer names. After page extents are computed from the
   * visibility-hidden tree, these entities are re-shown so their geometry can
   * be painted into OCGs that start OFF in Acrobat's Layers panel.
   */
  revealFrozenLayersForOcg?: ReadonlySet<string>
  /**
   * Shared embedded-image cache across pages of one document. Keyed by the
   * image byte buffer so transformed paint copies still resolve, and an
   * image used on several pages is decoded/embedded only once.
   */
  imageCache?: Map<Uint8Array, PDFImage>
  /**
   * Embedded-font registry for `text` draw ops (`textMode: 'text'`). Shared
   * across the pages of one document so fonts embed (subset) once and glyph
   * encoding happens once per op.
   */
  fonts?: AcPdfFontManager
  /**
   * Document-scoped Form XObject dedup registry shared across pages, so
   * identical glyph/geometry forms embed once per document instead of once
   * per page.
   */
  formRegistry?: AcPdfFormRegistry
  /** Colour treatment for every paint operator. Defaults to `'color'`. */
  colorMode?: AcPdfColorMode
  /** Resolves layer-0 ByLayer colours inside block references. */
  inheritedLayerColors?: AcPdfInheritedLayerColors
  /**
   * How to union drawable boxes when {@link fitBox} and {@link layoutPlot}
   * are absent. Defaults to `'cluster'` (smart extents).
   */
  frameMode?: AcPdfFrameMode
}

/**
 * Serializes accumulated {@link AcPdfEntity} nodes into a PDF document.
 */
export class AcPdfDocumentWriter {
  /**
   * Creates a single-page document from `entities` and returns its bytes.
   * Multi-page exports use {@link writePage} against one shared document to
   * avoid serializing and re-parsing one PDF per layout.
   */
  static async write(
    entities: AcPdfEntity[],
    options: AcPdfWriteOptions
  ): Promise<Uint8Array> {
    const doc = await PDFDocument.create()
    doc.setProducer('MLightCAD pdf-renderer')
    doc.setCreator('MLightCAD')
    if (options.title) {
      doc.setTitle(options.title)
    }
    await AcPdfDocumentWriter.writePage(doc, entities, options)
    // Flush deferred font embeds and repair their font programs (see
    // AcPdfFontManager.finalize) before serialization.
    await options.fonts?.finalize()
    return doc.save({ useObjectStreams: true })
  }

  /**
   * Paints `entities` as a new page of `doc`.
   *
   * The page owns its content stream, but the OCG manager and embedded-image
   * cache can be shared with previously written pages to keep one layer per
   * CAD layer and a single image XObject per source image.
   */
  static async writePage(
    doc: PDFDocument,
    entities: AcPdfEntity[],
    options: AcPdfWriteOptions
  ): Promise<void> {
    // Explicit fitBox owns the frame when set; otherwise Layout plot /
    // Model-tab paper, else cluster (smart) or true union based on
    // frameMode. When Plot Area = Layout but paper-space geometry sits far
    // from the sheet origin, fit onto the page-setup paper instead of
    // emitting a blank page.
    const { bbox, layout, useLayoutCtm } = resolvePageFrame(entities, options)
    // Extents already exclude frozen geometry. Re-show it so OCG layers that
    // start OFF still contain paint operators Acrobat can toggle back on.
    if (options.revealFrozenLayersForOcg?.size) {
      acPdfRevealFrozenLayersForOcg(entities, options.revealFrozenLayersForOcg)
    }
    const page = doc.addPage([layout.pageWidth, layout.pageHeight])
    if (typeof options.background === 'number') {
      const c = options.background
      // Emitted through the writer (raw content stream) instead of
      // `page.drawRectangle` so the whole page content lives in one compact
      // stream and no operator objects are retained by pdf-lib.
      const background = new AcPdfContentWriter(page, doc, {
        imageCache: options.imageCache
      })
      background.push(
        `${(c >> 16) & 0xff} ${(c >> 8) & 0xff} ${c & 0xff} rg 0 0 ` +
          `${layout.pageWidth} ${layout.pageHeight} re f\n`
      )
      background.flushToPage(page)
    }

    const writer = new AcPdfContentWriter(page, doc, {
      minUserLineWidth:
        PDF_MIN_STROKE_PT / Math.max(Math.abs(layout.scale), 1e-12),
      // Absolute-mm lineweights convert with this scale at paint time.
      pageScale: layout.scale,
      imageCache: options.imageCache,
      fonts: options.fonts,
      formRegistry: options.formRegistry,
      colorMode: options.colorMode,
      // Drop float64 noise from path operands. The page CTM stays full
      // precision so framing does not drift.
      coordinateDecimals: pdfCoordinateDecimals(layout.scale)
    })
    const ocg = options.ocg ?? new AcPdfOcgManager(doc)
    for (const entity of entities) {
      const embeds: Promise<void>[] = []
      entity.forEachOp(op => {
        if (op.kind === 'image') {
          embeds.push(writer.embedImage(op))
        } else if (
          op.kind === 'text' &&
          op.hex === '' &&
          !(op.glyphHex && op.glyphHex.length > 0) &&
          options.fonts
        ) {
          // Encoding must happen before painting: paint bakes transformed
          // op copies, and those copies carry the encoded `hex`.
          embeds.push(options.fonts.embedOp(doc, op))
        }
      })
      await Promise.all(embeds)
    }

    writer.save()
    // Large survey coordinates lose precision once a viewer applies the page
    // CTM in float32. Subtract the framing-box center in double precision and
    // fold that origin into the CTM translation so both the path numbers and
    // the `cm` operands stay small — the same local-origin rebase three-renderer
    // applies before uploading vertex buffers. True Layout-plot pages keep
    // paper coordinates near the origin (empty bbox → no rebase).
    const origin = pdfRebaseOrigin(bbox)
    const drawingRebase = origin
      ? new AcGeMatrix3d().makeTranslation(-origin.x, -origin.y, 0)
      : undefined
    const drawingToPage = useLayoutCtm
      ? (() => {
          const m = layoutPlotDrawingToPageMatrix(layout, origin)
          return new AcGeMatrix3d().set(
            m.a,
            m.c,
            0,
            m.e,
            m.b,
            m.d,
            0,
            m.f,
            0,
            0,
            1,
            0,
            0,
            0,
            0,
            1
          )
        })()
      : new AcGeMatrix3d().set(
          layout.scale,
          0,
          0,
          layout.offsetX + (origin ? origin.x * layout.scale : 0),
          0,
          layout.scale,
          0,
          layout.offsetY + (origin ? origin.y * layout.scale : 0),
          0,
          0,
          1,
          0,
          0,
          0,
          0,
          1
        )
    writer.concatMatrix(drawingToPage)

    for (const entity of acPdfSortEntitiesByDrawOrder(entities)) {
      entity.paint({
        writer,
        ocg,
        embedActualText: options.embedTextActualText !== false,
        embedEntityMarkedContent: options.embedEntityMarkedContent === true,
        formReuse: false,
        inheritedLayerColors: options.inheritedLayerColors,
        localToDrawing: drawingRebase,
        drawingRebase
      })
    }
    writer.restore()
    // The raw content stream only reaches the page here: the string-based
    // writer accumulates chunks in memory, unlike the former pdf-lib operator
    // path that serialized automatically at save time.
    writer.flushToPage(page)
    ocg.attachToPage(page)
  }
}

/**
 * Chooses MediaBox / CTM framing for one page.
 *
 * True Layout plot (1:1 sheet) when content overlaps the page-setup rectangle;
 * otherwise fits paper-space drawables onto that sheet (still with plot
 * rotation) so title blocks drawn far from (0,0) are not lost.
 */
function resolvePageFrame(
  entities: AcPdfEntity[],
  options: AcPdfWriteOptions
): {
  bbox: AcGeBox2d
  layout: AcPdfPageLayout
  useLayoutCtm: boolean
} {
  // Headless / Display window framing must beat Model-tab page-setup
  // paper. Defense in depth if a caller still passes both: without this
  // branch, computePageLayout would ignore the window bbox and emit the
  // portrait sheet (makeall-plus clipped to a near-origin strip).
  if (options.fitBox) {
    const bbox = boxFromFit(options.fitBox)
    return {
      bbox,
      layout: computePageLayout(bbox, { ...options, layoutPlot: undefined }),
      useLayoutCtm: false
    }
  }
  if (options.layoutPlot) {
    const content = unionAllDrawableBoxes(entities)
    // Model-tab Fit-to-paper (and paper content that misses the sheet origin)
    // always scales drawables onto the page-setup MediaBox.
    // An empty box has no center to fit, so blank pages use the plain sheet.
    if (
      !content.isEmpty() &&
      (options.forceFitLayoutPaper ||
        !acPdfLayoutSheetIntersectsContent(options.layoutPlot, content))
    ) {
      return {
        bbox: content,
        layout: computeFitToLayoutPaper(content, options.layoutPlot),
        useLayoutCtm: true
      }
    }
    return {
      bbox: new AcGeBox2d(),
      layout: computeLayoutPlotPage(options.layoutPlot),
      useLayoutCtm: true
    }
  }
  // One paint-op walk for both clustering and nearby absorb (Smart). Extents
  // skips absorb but still applies fit slack so edges are not flush.
  // Smart drops leaf candidates covered by keep-interior XCLIP windows so
  // title-block density cannot peel a multi-sheet xref (1F平面图_t3); Extents
  // keeps those leaves so ink that straddles a clip edge is not under-framed.
  const candidates = collectDrawableCandidates(entities, {
    dropCoveredByXclip: options.frameMode !== 'union'
  }).filter(box => !isAbsurdClusterBox(box))
  const raw =
    options.frameMode === 'union'
      ? unionCandidateBoxes(candidates)
      : clusterDrawableBoxes(candidates)
  const bbox = raw.isEmpty()
    ? raw
    : finalizeModelSpaceFitBox(
        raw,
        options.frameMode !== 'union' ? candidates : undefined
      )
  return {
    bbox,
    layout: computePageLayout(bbox, options),
    useLayoutCtm: false
  }
}

/**
 * Search band beyond the smart cluster, as a fraction of the cluster's
 * longer edge. Catches border lines / labels that majority peeling dropped
 * but that still paint into the top/side page pad (问题五-1).
 */
const SMART_ABSORB_SPAN_FRACTION = 0.1

/**
 * Extra WCS expansion beyond the drawable union so centerline boxes that
 * omit half lineweight / glyph ink do not sit flush against the page edge.
 * Matches {@link PDF_PAGE_PADDING_FRACTION}: together with page-layout pad
 * this keeps ~2%+ visible margin even when soft-capped pages cannot grow.
 */
const FIT_BOX_LINEWEIGHT_SLACK_FRACTION = PDF_PAGE_PADDING_FRACTION

/**
 * Absorbs near-cluster drawables (when `candidates` is provided) and adds
 * light WCS slack so model-space pages keep a visible margin around the
 * painted frame.
 */
function finalizeModelSpaceFitBox(
  cluster: AcGeBox2d,
  candidates?: AcGeBox2d[]
): AcGeBox2d {
  let box = cluster.clone()
  if (candidates && candidates.length > 0) {
    box = absorbNearbyDrawableBoxes(box, candidates)
  }
  return expandFitBoxByFraction(box, FIT_BOX_LINEWEIGHT_SLACK_FRACTION)
}

/**
 * Unions any candidate that intersects the cluster expanded by
 * {@link SMART_ABSORB_SPAN_FRACTION}. Far outliers stay out so Smart does
 * not fall back to Extents. `candidates` must already be absurd-filtered.
 */
function absorbNearbyDrawableBoxes(
  cluster: AcGeBox2d,
  candidates: AcGeBox2d[]
): AcGeBox2d {
  const span = Math.max(boxSpan(cluster), 1e-9)
  const band = span * SMART_ABSORB_SPAN_FRACTION
  const probe = cluster.clone()
  probe.min.x -= band
  probe.min.y -= band
  probe.max.x += band
  probe.max.y += band

  // Reuse Smart preprocess so needle / absurd poison AABBs cannot re-enter
  // through the absorb band after clustering already dropped them.
  const filtered = filterSmartCandidateBoxes(candidates)
  const result = cluster.clone()
  // Reject boxes much larger than the cluster itself — a multi-km poison
  // INSERT can intersect the probe band yet re-inflate Smart back to Extents.
  const maxAbsorbSpan = span * 2
  for (const box of filtered) {
    if (boxSpan(box) > maxAbsorbSpan) {
      continue
    }
    if (probe.intersectsBox(box)) {
      result.union(box)
    }
  }
  return result
}

/** Expands a fit box by `fraction` of its width/height on each side. */
function expandFitBoxByFraction(box: AcGeBox2d, fraction: number): AcGeBox2d {
  if (box.isEmpty() || !(fraction > 0)) {
    return box
  }
  const w = Math.max(box.max.x - box.min.x, 0)
  const h = Math.max(box.max.y - box.min.y, 0)
  const out = box.clone()
  out.min.x -= w * fraction
  out.max.x += w * fraction
  out.min.y -= h * fraction
  out.max.y += h * fraction
  return out
}

function boxFromFit(fit: {
  min: { x: number; y: number }
  max: { x: number; y: number }
}): AcGeBox2d {
  const box = new AcGeBox2d()
  box.min.set(fit.min.x, fit.min.y)
  box.max.set(fit.max.x, fit.max.y)
  return box
}

/**
 * Absolute coordinate / span ceiling for PDF framing.
 *
 * Matches SVG / HTML zoom-to-fit. Values at or above this are corrupt
 * (bad transforms, RAY leftovers) and never contribute to the page box.
 */
const ABSURD_PDF_EXTENT = 1e10

/**
 * Max long/short edge ratio kept as a Smart framing candidate.
 *
 * Same ceiling as viewer Zoom Smart (`AC_TR_MAX_SMART_EXTENT_ASPECT`): a
 * needle-thin corrupt AABB otherwise dominates size-weighted peeling and
 * collapses the page to a strip while Extents stays correct.
 */
const MAX_SMART_EXTENT_ASPECT = 100

/**
 * True for AutoCAD infinite construction entities whose paint segments are
 * drawn at ±1e6 for display. Matches canvas Zoom Extents / Zoom Smart
 * exclusion of RAY / XLINE so PDF Smart and Extents do not frame those
 * display stubs.
 */
function isInfiniteConstructionEntityType(entityType: string): boolean {
  const type = entityType.trim().toLowerCase()
  return type === 'ray' || type === 'xline'
}

/**
 * Paint-span floor matching three-renderer `BATCH_UNBOUNDED_GEOMETRY_EXTENT`
 * (RAY / XLINE display stubs).
 */
const UNBOUNDED_CONSTRUCTION_PAINT_SPAN = 5e5

/**
 * True when a paint AABB looks like a RAY / XLINE ±1e6 display stub even if
 * {@link AcPdfEntity.entityType} was not tagged (defense in depth for
 * converters / collect paths that omit the type).
 *
 * Requires both a huge span and a high aspect so square site / sheet boxes
 * in millimetre drawings (span can exceed 5e5) are not dropped.
 */
function isUnboundedConstructionPaintBox(box: AcGeBox2d): boolean {
  const span = boxSpan(box)
  if (span < UNBOUNDED_CONSTRUCTION_PAINT_SPAN) {
    return false
  }
  return boxAspect(box) > 20
}

/** Characteristic size so thin edges still vote and point boxes weigh nothing. */
function boxClusterWeight(box: AcGeBox2d): number {
  const w = Math.max(box.max.x - box.min.x, 0)
  const h = Math.max(box.max.y - box.min.y, 0)
  return Math.max(w * h, w, h)
}

function boxSpan(box: AcGeBox2d): number {
  return Math.max(box.max.x - box.min.x, box.max.y - box.min.y, 0)
}

function boxAspect(box: AcGeBox2d): number {
  const w = Math.max(box.max.x - box.min.x, 0)
  const h = Math.max(box.max.y - box.min.y, 0)
  return Math.max(w, h) / Math.max(Math.min(w, h), 1e-9)
}

function isAbsurdClusterBox(box: AcGeBox2d): boolean {
  if (boxSpan(box) >= ABSURD_PDF_EXTENT) {
    return true
  }
  return (
    Math.abs(box.min.x) >= ABSURD_PDF_EXTENT ||
    Math.abs(box.min.y) >= ABSURD_PDF_EXTENT ||
    Math.abs(box.max.x) >= ABSURD_PDF_EXTENT ||
    Math.abs(box.max.y) >= ABSURD_PDF_EXTENT
  )
}

/**
 * Drops relative-outlier spans and needle-thin poison AABBs (Zoom Smart
 * preprocess). Absolute absurd boxes must already be filtered out.
 *
 * Candidates should already come from {@link AcPdfEntity.paintFramingBox}
 * (draw-op bounds). The median×50 gate remains as a safety net for rare
 * leftover inflated boxes.
 */
function filterSmartCandidateBoxes(boxes: AcGeBox2d[]): AcGeBox2d[] {
  if (boxes.length === 0) {
    return boxes
  }
  const sizes = boxes.map(box => Math.max(boxSpan(box), 1e-9))
  sizes.sort((a, b) => a - b)
  const medianSize = sizes[Math.floor(sizes.length / 2)] || 1
  const hugeSpan = Math.max(medianSize * 50, ABSURD_PDF_EXTENT)
  return boxes.filter(box => {
    const span = boxSpan(box)
    return span < hugeSpan && boxAspect(box) <= MAX_SMART_EXTENT_ASPECT
  })
}

/**
 * Drops boxes whose center sits outlier-scale away from the median center.
 *
 * Matches Zoom Smart / HTML export: catches tiny far leftovers the span
 * filter misses, including when fewer than 8 candidates remain (gap
 * clustering never runs).
 */
function peelFarCenterBoxes(boxes: AcGeBox2d[]): AcGeBox2d[] {
  if (boxes.length < 2) {
    return boxes
  }
  const centers = boxes.map(box => ({
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    box
  }))
  const xs = centers.map(c => c.x).sort((a, b) => a - b)
  const ys = centers.map(c => c.y).sort((a, b) => a - b)
  const medX = xs[Math.floor(xs.length / 2)]!
  const medY = ys[Math.floor(ys.length / 2)]!
  const sizes = boxes.map(box => Math.max(boxSpan(box), 1e-9))
  sizes.sort((a, b) => a - b)
  const medianSize = sizes[Math.floor(sizes.length / 2)] || 1
  const limit = Math.max(medianSize * 50, ABSURD_PDF_EXTENT)
  const kept = centers.filter(c => Math.hypot(c.x - medX, c.y - medY) <= limit)
  return kept.length > 0 ? kept.map(c => c.box) : boxes
}

/**
 * Caps per-box majority weight so one corrupt INSERT AABB (origin↔survey
 * double-transform, or a paper block whose children leaked model coords)
 * cannot outvote the real sheet / site cluster. Dense title-block leaves
 * are already excluded by collecting one box per parent subtree.
 */
function cappedClusterWeight(box: AcGeBox2d, medianSize: number): number {
  const raw = boxClusterWeight(box)
  const cap = Math.max(medianSize, 1e-9) * Math.max(medianSize, 1e-9) * 100
  return Math.min(raw, cap)
}

function sideUnionSpan(side: Array<{ box: AcGeBox2d }>): number {
  const union = new AcGeBox2d()
  for (const item of side) {
    union.union(item.box)
  }
  return boxSpan(union)
}

function splitDominantCluster(
  boxes: AcGeBox2d[],
  axis: 'x' | 'y'
): AcGeBox2d[] {
  if (boxes.length < 8) {
    return boxes
  }
  // Recompute from the current candidate set (matches Zoom Smart). A frozen
  // median from the pre-peel mix lets a dense island of tiny boxes collapse
  // outlierGap so the real site is shredded after the island is removed.
  const sizes = boxes.map(box => Math.max(boxSpan(box), 1e-9))
  sizes.sort((a, b) => a - b)
  const medianSize = sizes[Math.floor(sizes.length / 2)] || 1
  const keyed = boxes
    .map(box => ({
      value:
        axis === 'x'
          ? (box.min.x + box.max.x) / 2
          : (box.min.y + box.max.y) / 2,
      box,
      weight: cappedClusterWeight(box, medianSize)
    }))
    .sort((a, b) => a.value - b.value)
  const span = keyed[keyed.length - 1].value - keyed[0].value
  if (!(span > 0)) {
    return boxes
  }
  let bestGap = 0
  let bestIndex = 0
  for (let i = 1; i < keyed.length; i++) {
    const gap = keyed[i].value - keyed[i - 1].value
    if (gap > bestGap) {
      bestGap = gap
      bestIndex = i
    }
  }
  const left = keyed.slice(0, bestIndex)
  const right = keyed.slice(bestIndex)
  const leftWeight = left.reduce((sum, item) => sum + item.weight, 0)
  const rightWeight = right.reduce((sum, item) => sum + item.weight, 0)
  const leftMaxWeight = left.reduce(
    (max, item) => Math.max(max, item.weight),
    0
  )
  const rightMaxWeight = right.reduce(
    (max, item) => Math.max(max, item.weight),
    0
  )
  const pickLeft = pickDominantClusterSide(
    left.length,
    right.length,
    leftWeight,
    rightWeight,
    sideUnionSpan(left),
    sideUnionSpan(right),
    leftMaxWeight,
    rightMaxWeight
  )
  const majority = pickLeft ? left : right
  const minority = pickLeft ? right : left
  const majorityWeight = pickLeft ? leftWeight : rightWeight
  const minorityWeight = pickLeft ? rightWeight : leftWeight
  // A handful of stray drawables (detached labels / origin leftovers) sitting
  // far from the drawing must not defeat the gap gate just because a few
  // bridged candidates shorten the largest raw gap below 20% of the span.
  // Peel them when they are both rare and weightless against the majority.
  const tinyOutlierGroup =
    minority.length <= Math.max(16, keyed.length * 0.005) &&
    minorityWeight <= (majorityWeight + minorityWeight) * 0.01
  if (bestGap < span * 0.2 && !tinyOutlierGroup) {
    return boxes
  }
  // Require an outlier-scale gap relative to typical spacing inside the
  // majority side. Using the majority's full axis extent fails when that
  // side still contains a second far subcluster (origin leftover + INSERT
  // double-transform): majExtent becomes huge and peeling never starts.
  // Median nearest-neighbor gap stays small for real drawings and for
  // dense samples (gradient hatch rows), so nearby columns are kept.
  const majNnGaps: number[] = []
  for (let i = 1; i < majority.length; i++) {
    majNnGaps.push(majority[i].value - majority[i - 1].value)
  }
  majNnGaps.sort((a, b) => a - b)
  const typicalGap =
    majNnGaps.length > 0
      ? majNnGaps[Math.floor(majNnGaps.length / 2)] || medianSize
      : medianSize
  const outlierGap = Math.max(typicalGap * 10, medianSize * 20)
  if (bestGap < outlierGap) {
    return boxes
  }
  return majority.map(item => item.box)
}

/**
 * Chooses which side of a gap peel is the dominant drawing.
 *
 * Count majority (#1049) stops a few giant INSERTs from outvoting many real
 * drawables by capped weight. When count and weight disagree, prefer the
 * spatially larger side unless that side is giant-dominated (one box owns
 * most of its weight, or only one/two boxes) — otherwise a dense far stray
 * island (问题二) wins by subtree count while the real site plan is peeled.
 */
function pickDominantClusterSide(
  leftCount: number,
  rightCount: number,
  leftWeight: number,
  rightWeight: number,
  leftSpan: number,
  rightSpan: number,
  leftMaxWeight: number,
  rightMaxWeight: number
): boolean {
  const countPickLeft = leftCount >= rightCount
  const weightPickLeft = leftWeight >= rightWeight
  const countSideWeight = countPickLeft ? leftWeight : rightWeight
  const otherSideWeight = countPickLeft ? rightWeight : leftWeight
  const useCountMajority =
    leftCount !== rightCount && countSideWeight >= otherSideWeight * 0.05
  if (!useCountMajority) {
    return weightPickLeft
  }
  if (countPickLeft === weightPickLeft) {
    return countPickLeft
  }
  const spanPickLeft = leftSpan >= rightSpan
  const largerSpan = Math.max(leftSpan, rightSpan)
  const smallerSpan = Math.max(Math.min(leftSpan, rightSpan), 1e-9)
  // Require a clear size gap so near-ties still follow count (#1049).
  if (largerSpan < smallerSpan * 2) {
    return countPickLeft
  }
  const largerCount = spanPickLeft ? leftCount : rightCount
  const largerWeight = spanPickLeft ? leftWeight : rightWeight
  const largerMaxWeight = spanPickLeft ? leftMaxWeight : rightMaxWeight
  // Giant-dominated side: keep count majority. Covers a lone INSERT and a
  // giant plus a couple of nearby leftovers that would otherwise pass a
  // raw count>2 gate.
  if (
    largerCount <= 2 ||
    largerMaxWeight >= Math.max(largerWeight, 1e-9) * 0.85
  ) {
    return countPickLeft
  }
  // Spatially large but still weight-light vs the dense count side — do not
  // frame empty margin / sparse leftovers.
  if (largerWeight < countSideWeight * 0.5) {
    return countPickLeft
  }
  return spanPickLeft
}

/**
 * Collects one framing candidate per visible drawable subtree (INSERT parent
 * box, not every TEXT leaf). Empty point boxes are skipped.
 *
 * Uses {@link AcPdfEntity.paintFramingBox} (world-space draw-op bounds) so
 * MediaBox matches what paints — the same idea as canvas Zoom Extents batch
 * geometry. Maintained {@link AcPdfEntity.box} can be multi-km after INSERT
 * matrix leftovers while ops stay on the real sheet (问题四).
 *
 * When `dropCoveredByXclip` is set (Smart / cluster only), keep-interior
 * XCLIP roots are marked and other candidates whose centers fall inside
 * those clip windows are dropped — Zoom Smart `allForSmartExtents`
 * root-only — so dense title-block siblings cannot majority-peel a
 * multi-sheet xref down to one sidebar (1F平面图_t3). Extents skips the
 * drop so paint that straddles a clip edge still contributes to the union.
 */
function collectDrawableCandidates(
  entities: AcPdfEntity[],
  options?: { dropCoveredByXclip?: boolean }
): AcGeBox2d[] {
  const candidates: AcGeBox2d[] = []
  const xclipWindows: AcGeBox2d[] = []
  const xclipCandidateIndexes = new Set<number>()
  const visit = (entity: AcPdfEntity) => {
    if (!entity.visible) {
      return
    }
    const clipWindow = entity.keepInteriorClipWorldBox()
    // Always frame from paint∩clip (not the raw clip AABB) so a sparse
    // XCLIP does not MediaBox empty margin. Coverage tests below still use
    // the full clip window so siblings in that margin are dropped for Smart.
    const box = entity.paintFramingBox()
    // RAY / XLINE still paint for visibility, but their ±1e6 stubs must not
    // own MediaBox / Smart / Extents (canvas Zoom Extents already skips them).
    // Nested stubs under untyped INSERT children are omitted inside
    // paintFramingBox; this also drops typed roots and residual huge needles.
    if (
      isInfiniteConstructionEntityType(entity.entityType) ||
      (!box.isEmpty() && isUnboundedConstructionPaintBox(box))
    ) {
      return
    }
    if (
      !box.isEmpty() &&
      Number.isFinite(box.min.x) &&
      Number.isFinite(box.min.y) &&
      Number.isFinite(box.max.x) &&
      Number.isFinite(box.max.y)
    ) {
      // Point boxes (empty-string TEXT, etc.) add density without extent.
      if (boxClusterWeight(box) > 0) {
        // Parent already unions its children (INSERT / group). Use that one
        // candidate so leaf density cannot peel the sheet away from the frame.
        const index = candidates.length
        candidates.push(box)
        if (clipWindow && !clipWindow.isEmpty()) {
          xclipWindows.push(clipWindow)
          xclipCandidateIndexes.add(index)
        }
      }
      return
    }
    // Async mtext groups keep an empty parent box until/unless refreshed;
    // still consider children so INSERT/arc-aligned labels frame correctly.
    for (let i = 0; i < entity.childCount; i++) {
      const child = entity.childAt(i)
      if (child) {
        visit(child)
      }
    }
  }
  for (const entity of entities) {
    visit(entity)
  }
  if (!options?.dropCoveredByXclip || xclipWindows.length === 0) {
    return candidates
  }
  return dropCandidatesCoveredByXclipWindows(
    candidates,
    xclipWindows,
    xclipCandidateIndexes
  )
}

/**
 * Drops non-XCLIP candidates whose center lies inside a keep-interior XCLIP
 * window. XCLIP root candidates (by index) stay so Smart frames the sheet.
 */
function dropCandidatesCoveredByXclipWindows(
  candidates: AcGeBox2d[],
  xclipWindows: AcGeBox2d[],
  xclipCandidateIndexes: Set<number>
): AcGeBox2d[] {
  return candidates.filter((box, index) => {
    if (xclipCandidateIndexes.has(index)) {
      return true
    }
    const cx = (box.min.x + box.max.x) / 2
    const cy = (box.min.y + box.max.y) / 2
    return !xclipWindows.some(
      window =>
        cx >= window.min.x &&
        cx <= window.max.x &&
        cy >= window.min.y &&
        cy <= window.max.y
    )
  })
}

/**
 * True geometric union of visible drawable AABBs (AutoCAD Extents), after
 * dropping absurd ~1e75 leftover boxes that are not real geometry.
 */
function unionAllDrawableBoxes(entities: AcPdfEntity[]): AcGeBox2d {
  return unionCandidateBoxes(
    collectDrawableCandidates(entities).filter(box => !isAbsurdClusterBox(box))
  )
}

function unionCandidateBoxes(boxes: AcGeBox2d[]): AcGeBox2d {
  const result = new AcGeBox2d()
  for (const box of boxes) {
    result.union(box)
  }
  return result
}

/**
 * Unions the primary geometry cluster. Header EXTMIN/EXTMAX and a naive
 * union of every drawable are unreliable: origin leftovers plus INSERT
 * double-transforms sit tens of millions of units away and collapse the
 * real drawing to a speck.
 *
 * Cluster candidates are one box per drawable subtree from painted op
 * bounds ({@link AcPdfEntity.paintFramingBox}). Preprocessing matches Zoom
 * Smart (relative-span drop, needle-aspect drop, far-center peel); majority
 * peeling uses drawable-subtree count with a guarded weight fallback
 * (#1049), then prefers the spatially larger side when count and weight
 * disagree (问题二 dense stray island). Page breathing room comes from the
 * 2% edge padding in {@link computePageLayout}, plus a small WCS slack
 * after absorb.
 *
 * The former paper-space “INSERT larger than 1.5× viewport” filter is gone:
 * legitimate title-block INSERTs often dwarf a default/detail viewport
 * (see issue #988).
 */
function clusterDrawableBoxes(candidates: AcGeBox2d[]): AcGeBox2d {
  let boxes = filterSmartCandidateBoxes(candidates)
  const peeled = peelFarCenterBoxes(boxes)
  boxes = peeled.length > 0 ? peeled : boxes

  const fallback = unionCandidateBoxes(boxes)
  if (boxes.length < 8) {
    return fallback
  }
  let previous = -1
  while (boxes.length !== previous) {
    previous = boxes.length
    boxes = splitDominantCluster(boxes, 'x')
    boxes = splitDominantCluster(boxes, 'y')
  }
  const clustered = unionCandidateBoxes(boxes)
  return clustered.isEmpty() ? fallback : clustered
}
