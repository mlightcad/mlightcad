import { AcGeBox2d } from '@mlightcad/data-model'
import { PDFDocument, PDFRawStream } from 'pdf-lib'
import pako from 'pako'

import { AcPdfDocumentWriter } from '../src/pdf/AcPdfDocumentWriter'
import {
  computePageLayout,
  mapDrawingToPage,
  PDF_PAGE_PADDING_FRACTION,
  pdfCoordinateDecimals
} from '../src/pdf/AcPdfPageLayout'
import { AcPdfEntity } from '../src/renderer/AcPdfEntity'

function entityWithBox(minX: number, minY: number, maxX: number, maxY: number) {
  const entity = new AcPdfEntity()
  entity.box.min.set(minX, minY)
  entity.box.max.set(maxX, maxY)
  entity.addOp({
    kind: 'stroke',
    points: [minX, minY, maxX, maxY],
    style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
  })
  return entity
}

/** Mirrors finalizeModelSpaceFitBox's lineweight slack (no nearby absorb). */
function withFitSlack(box: AcGeBox2d): AcGeBox2d {
  const fraction = PDF_PAGE_PADDING_FRACTION
  const w = Math.max(box.max.x - box.min.x, 0)
  const h = Math.max(box.max.y - box.min.y, 0)
  const out = box.clone()
  out.min.x -= w * fraction
  out.max.x += w * fraction
  out.min.y -= h * fraction
  out.max.y += h * fraction
  return out
}

async function pageSize(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages()[0].getSize()
}

describe('AcPdfDocumentWriter extents', () => {
  it('drops origin/double-transform outliers so survey-grid geometry fills the page', async () => {
    const cluster: ReturnType<typeof entityWithBox>[] = []
    for (let i = 0; i < 20; i++) {
      cluster.push(entityWithBox(37500000 + i, 3460000, 37502000 + i, 3468000))
    }
    cluster.push(entityWithBox(0, 0, 1, 1))
    cluster.push(entityWithBox(75000000, 6900000, 75002000, 6908000))
    for (let i = 0; i < 15; i++) {
      cluster.push(entityWithBox(75000000 + i, 6900000, 75002000 + i, 6908000))
    }

    const bytes = await AcPdfDocumentWriter.write(cluster, {
      insunits: 6,
      background: 'none'
    })
    const size = await pageSize(bytes)
    expect(size.width / size.height).toBeLessThan(8)
    expect(size.height).toBeGreaterThan(2000)
  })

  it('uses drawable count when a giant INSERT has more capped weight', async () => {
    const roots: ReturnType<typeof entityWithBox>[] = []
    for (let col = 0; col < 5; col++) {
      for (let row = 0; row < 4; row++) {
        const x = 1000 + col * 4
        const y = row * 4
        roots.push(entityWithBox(x, y, x + 2, y + 2))
      }
    }
    const giant = entityWithBox(0, 0, 100, 100)
    giant.entityType = 'INSERT'
    roots.push(giant)

    const bytes = await AcPdfDocumentWriter.write(roots, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    const main = new AcGeBox2d()
    main.min.set(1000, 0)
    main.max.set(1018, 14)
    const expected = computePageLayout(withFitSlack(main), { insunits: 4 })
    // The 20 real drawables outweigh the INSERT by count (80 vs 400 by
    // capped weight). Weight-only majority framing would select the INSERT.
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('keeps count majority when a giant INSERT has two nearby leftovers', async () => {
    // Span override must not treat (giant + 2 crumbs) as a real site just
    // because largerCount > 2 — the giant still owns ~all of that side's
    // capped weight (#1049).
    const roots: ReturnType<typeof entityWithBox>[] = []
    for (let col = 0; col < 5; col++) {
      for (let row = 0; row < 4; row++) {
        const x = 1000 + col * 4
        const y = row * 4
        roots.push(entityWithBox(x, y, x + 2, y + 2))
      }
    }
    const giant = entityWithBox(0, 0, 100, 100)
    giant.entityType = 'INSERT'
    roots.push(giant)
    roots.push(entityWithBox(2, 2, 3, 3))
    roots.push(entityWithBox(4, 4, 5, 5))

    const bytes = await AcPdfDocumentWriter.write(roots, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    const main = new AcGeBox2d()
    main.min.set(1000, 0)
    main.max.set(1018, 14)
    const expected = computePageLayout(withFitSlack(main), { insunits: 4 })
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('prefers a large site plan over a denser far stray island (问题二)', async () => {
    // Mirrors 问题二 model space: a real site (fewer but larger subtrees) on
    // the left and a dense far island of tiny drawables on the right. Pure
    // count-majority peels the site and MediaBoxes only the island.
    const roots: ReturnType<typeof entityWithBox>[] = []
    for (let col = 0; col < 6; col++) {
      for (let row = 0; row < 5; row++) {
        const x = col * 150
        const y = row * 150
        roots.push(entityWithBox(x, y, x + 120, y + 120))
      }
    }
    for (let i = 0; i < 80; i++) {
      const x = 2000 + (i % 8) * 2
      const y = Math.floor(i / 8) * 2
      roots.push(entityWithBox(x, y, x + 1.5, y + 1.5))
    }

    const bytes = await AcPdfDocumentWriter.write(roots, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    const site = new AcGeBox2d()
    site.min.set(0, 0)
    site.max.set(870, 720)
    const expected = computePageLayout(withFitSlack(site), { insunits: 4 })
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('frames a title-block INSERT much larger than a small viewport (#988)', async () => {
    // A1 title-block INSERT with AutoCAD's default-sized floating viewport.
    // The old 1.5× viewport INSERT filter dropped the frame and cropped the
    // page to the viewport.
    const frame = entityWithBox(0, 0, 841, 594)
    frame.entityType = 'INSERT'
    const viewport = entityWithBox(100, 100, 108.4, 106.4)
    viewport.entityType = 'VIEWPORT_CONTENT'
    const bytes = await AcPdfDocumentWriter.write([viewport, frame], {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    // Sheet ≈ 841×594 mm → ~2384×1684 pt with 2% pad; must not collapse to
    // the ~8×6 viewport (~25×20 pt).
    expect(size.width).toBeGreaterThan(2000)
    expect(size.height).toBeGreaterThan(1400)
    expect(size.width / size.height).toBeLessThan(2)
  })

  it('frames paper via layout plot paper size (AutoCAD Layout)', async () => {
    const viewport = entityWithBox(100, 100, 108.4, 106.4)
    viewport.entityType = 'VIEWPORT_CONTENT'
    const bytes = await AcPdfDocumentWriter.write([viewport], {
      insunits: 4,
      background: 'none',
      layoutPlot: {
        widthMm: 841,
        heightMm: 594,
        paperUnits: 'mm',
        rotation: 0
      }
    })
    const size = await pageSize(bytes)
    expect(size.width).toBeCloseTo(841 * (72 / 25.4), 1)
    expect(size.height).toBeCloseTo(594 * (72 / 25.4), 1)
  })

  it('drops absurd INSERT extents so the sheet can still frame', async () => {
    // Without the old 1.5× viewport INSERT filter, absurd leftover boxes must
    // still be rejected by isAbsurdClusterBox before clustering.
    const frame = entityWithBox(1104.77, -367.52, 2293.77, 473.48)
    frame.entityType = 'INSERT'
    const viewport = entityWithBox(1200, -300, 2050, 430)
    viewport.entityType = 'VIEWPORT_CONTENT'
    const absurd = entityWithBox(0, 0, 1e75, 1e63)
    absurd.entityType = 'INSERT'
    const bytes = await AcPdfDocumentWriter.write([absurd, viewport, frame], {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    expect(size.width).toBeGreaterThan(2500)
    expect(size.height).toBeGreaterThan(2000)
    expect(size.width).toBeLessThan(5000)
    expect(size.height).toBeLessThan(4000)
  })

  it('excludes RAY/XLINE display stubs from Smart and Extents framing', async () => {
    // makeall-plus.dwg: finite site plus RAY (+1e6) and XLINE (±1e6) paint.
    // Aspect/span heuristics alone keep a slightly diagonal RAY (aspect ~49).
    const site = entityWithBox(0, 0, 100, 80)
    const ray = entityWithBox(10, 0.5, 1e6, 20400)
    ray.entityType = 'Ray'
    const xline = entityWithBox(-1e6, 0.14, 1e6, 0.14)
    xline.entityType = 'Xline'
    const main = new AcGeBox2d()
    main.min.set(0, 0)
    main.max.set(100, 80)
    const expected = computePageLayout(withFitSlack(main), { insunits: 4 })

    for (const frameMode of ['cluster', 'union'] as const) {
      const bytes = await AcPdfDocumentWriter.write([site, ray, xline], {
        insunits: 4,
        background: 'none',
        frameMode
      })
      const size = await pageSize(bytes)
      expect(size.width).toBeCloseTo(expected.pageWidth, 0)
      expect(size.height).toBeCloseTo(expected.pageHeight, 0)
    }
  })

  it('peels a tiny far stray group when sparse bridges hide the outlier gap', async () => {
    // Mirrors 问题五-2: the main drawing plus a handful of detached labels
    // scattered toward the origin. Chain boxes keep every raw gap below 20%
    // of the full span, which used to defeat the cluster gate and make Smart
    // silently frame the whole Extents union.
    const roots: ReturnType<typeof entityWithBox>[] = []
    for (let col = 0; col < 10; col++) {
      for (let row = 0; row < 10; row++) {
        const x = 204 + col * 2
        const y = row * 2
        roots.push(entityWithBox(x, y, x + 2, y + 2))
      }
    }
    for (const x of [25, 70, 115, 160]) {
      roots.push(entityWithBox(x, 0, x + 1, 1))
    }
    for (let i = 0; i < 3; i++) {
      roots.push(entityWithBox(-20 + i, 0, -19 + i, 1))
    }

    const bytes = await AcPdfDocumentWriter.write(roots, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    const main = new AcGeBox2d()
    main.min.set(204, 0)
    main.max.set(224, 20)
    const expected = computePageLayout(withFitSlack(main), { insunits: 4 })
    // Frames the 20×20 main drawing, not the ~244×20 union with strays.
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('drops multi-km poison INSERTs when tiny leaves collapse a plain median (问题四)', async () => {
    // Swarms of sub-unit boxes used to pull medianSize near zero so a
    // ~3.5e6-span poison AABB passed median*50 and Smart framed like Extents
    // — the real drawing shrank into a corner of a huge blank page.
    const roots: ReturnType<typeof entityWithBox>[] = []
    for (let i = 0; i < 200; i++) {
      roots.push(
        entityWithBox(1000 + i * 0.01, 2000, 1000.5 + i * 0.01, 2000.5)
      )
    }
    for (let col = 0; col < 10; col++) {
      for (let row = 0; row < 10; row++) {
        const x = 1000 + col * 100
        const y = 2000 + row * 100
        roots.push(entityWithBox(x, y, x + 80, y + 80))
      }
    }
    const poison = entityWithBox(-100000, -1000000, 400000, 3500000)
    poison.entityType = 'INSERT'
    roots.push(poison)

    const bytes = await AcPdfDocumentWriter.write(roots, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    const main = new AcGeBox2d()
    main.min.set(1000, 2000)
    main.max.set(1980, 2980)
    const expected = computePageLayout(withFitSlack(main), { insunits: 4 })
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('absorbs a near-cluster border line so page padding is not eaten', async () => {
    // Smart peels the lone top border when it sits across a gap, then paints
    // it anyway — that used to consume the top 2% pad (问题五-1). Absorbing
    // drawables that intersect a 10% band around the cluster keeps the pad.
    const roots: ReturnType<typeof entityWithBox>[] = []
    for (let col = 0; col < 10; col++) {
      for (let row = 0; row < 10; row++) {
        const x = col * 2
        const y = row * 2
        roots.push(entityWithBox(x, y, x + 2, y + 2))
      }
    }
    // Just above the 0..20 cluster (span 20 → 10% band = 2); within absorb.
    roots.push(entityWithBox(0, 20.5, 20, 21))

    const bytes = await AcPdfDocumentWriter.write(roots, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    const frame = new AcGeBox2d()
    frame.min.set(0, 0)
    frame.max.set(20, 21)
    const expected = computePageLayout(withFitSlack(frame), { insunits: 4 })
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('drops needle-thin poison AABBs so Smart does not collapse to a strip', async () => {
    // Same failure Zoom Smart fixed: a ~12k×37e6 strip wins size-weighted
    // peeling and produces a needle-thin page while Extents stays correct.
    const site: ReturnType<typeof entityWithBox>[] = []
    for (let i = 0; i < 20; i++) {
      const minX = 3000 + (i % 10) * 15000
      const minY = 1000 + Math.floor(i / 10) * 200000
      site.push(entityWithBox(minX, minY, minX + 15000, minY + 99000))
    }
    site.push(entityWithBox(124832, 65700, 137626, 37646184))

    const bytes = await AcPdfDocumentWriter.write(site, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    expect(size.width / size.height).toBeGreaterThan(0.05)
    expect(size.height).toBeLessThan(5000)
  })

  it('peels far-center leftovers when fewer than 8 candidates remain', async () => {
    // Gap clustering requires ≥8 boxes. Absolute-absurd filtering keeps
    // coords under 1e10, but a near-zero box whose center is still
    // outlier-scale from the median (hypot > 1e10) must be peeled so the
    // page frames the real pair instead of the soft-capped union.
    const bytes = await AcPdfDocumentWriter.write(
      [
        entityWithBox(100, 0, 200, 100),
        entityWithBox(200, 0, 300, 100),
        entityWithBox(9.5e9, 9.5e9, 9.5e9 + 1, 9.5e9 + 1)
      ],
      { insunits: 4, background: 'none' }
    )
    const size = await pageSize(bytes)
    const main = new AcGeBox2d()
    main.min.set(100, 0)
    main.max.set(300, 100)
    const expected = computePageLayout(withFitSlack(main), { insunits: 4 })
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('keeps a full-sheet IMAGE larger than the viewport when framing paper', async () => {
    const viewport = entityWithBox(1200, -300, 2050, 430)
    viewport.entityType = 'VIEWPORT_CONTENT'
    const sheetImage = entityWithBox(1100, -400, 2400, 500)
    sheetImage.entityType = 'IMAGE'
    const bytes = await AcPdfDocumentWriter.write([viewport, sheetImage], {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    expect(size.width).toBeGreaterThan(2500)
    expect(size.height).toBeGreaterThan(2000)
    expect(size.width / size.height).toBeLessThan(2)
  })

  it('drops absurd 1e75 extents so survey geometry can still frame the page', async () => {
    const survey: ReturnType<typeof entityWithBox>[] = []
    for (let i = 0; i < 20; i++) {
      survey.push(entityWithBox(37500000 + i, 3460000, 37502000 + i, 3468000))
    }
    survey.push(
      entityWithBox(0, 0, 1.5110753822651489e75, 5.8139644398197745e63)
    )
    const bytes = await AcPdfDocumentWriter.write(survey, {
      insunits: 6,
      background: 'none'
    })
    const size = await pageSize(bytes)
    expect(size.width / size.height).toBeLessThan(8)
    expect(size.height).toBeGreaterThan(2000)
  })

  it('frames a title-block INSERT by its sheet box, not its dense stamp leaves', async () => {
    // Paper-space sheet: A0 frame INSERT (parent box = full sheet) whose
    // children are mostly stamp/table TEXT in the bottom-right corner, plus
    // a viewport clip sibling. Leaf-majority clustering used to peel the
    // frame and frame only the ~400×30 stamp strip.
    const frame = new AcPdfEntity()
    frame.box.min.set(1104.77, -367.52)
    frame.box.max.set(2293.77, 473.48)
    frame.entityType = 'INSERT'
    frame.addOp({
      kind: 'stroke',
      points: [1104.77, -367.52, 2293.77, 473.48],
      style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
    })
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 20; col++) {
        const x0 = 1890 + col * 18
        const y0 = -350 + row * 5
        const leaf = entityWithBox(x0, y0, x0 + 16, y0 + 4)
        frame.addChild(leaf)
      }
    }

    const viewport = entityWithBox(1200, -300, 2050, 430)
    const bytes = await AcPdfDocumentWriter.write([viewport, frame], {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    // Full A0-ish extents (~1189×841 mm) at mm→pt with 2% padding → both
    // sides well above the collapsed stamp strip (~1124×85 pt).
    expect(size.width).toBeGreaterThan(2500)
    expect(size.height).toBeGreaterThan(2000)
    expect(size.width / size.height).toBeLessThan(2)
  })

  it('ignores zero-size paper TEXT points that would otherwise outvote the sheet', async () => {
    // Mirrors 问题二 layout roots: A0 frame + viewport + many empty TEXT
    // insertion points near the stamp. Count-majority clustering framed only
    // those points (~1×60 drawing units).
    const frame = entityWithBox(1104.77, -367.52, 2293.77, 473.48)
    const viewport = entityWithBox(1131.66, -274.44, 1985.82, 461.41)
    const roots = [viewport, frame]
    for (let i = 0; i < 12; i++) {
      const x = 2030.6 + i * 0.05
      const y = -265 + i * 5
      roots.push(entityWithBox(x, y, x, y))
    }
    const bytes = await AcPdfDocumentWriter.write(roots, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    expect(size.width).toBeGreaterThan(2500)
    expect(size.height).toBeGreaterThan(2000)
  })

  it('fits layout content drawn far from paper origin onto the sheet', async () => {
    // 蓝田记翼-style: A4 Layout plot, title block around (3000,5500).
    const frame = entityWithBox(3018, 5492, 7357, 7883)
    const detail = entityWithBox(4000, 6000, 5000, 7000)
    const bytes = await AcPdfDocumentWriter.write([frame, detail], {
      insunits: 4,
      background: 'none',
      layoutPlot: {
        widthMm: 210,
        heightMm: 297,
        paperUnits: 'mm',
        rotation: 90,
        marginLeftMm: 7.5,
        marginBottomMm: 20,
        marginRightMm: 7.5,
        marginTopMm: 20
      }
    })
    const size = await pageSize(bytes)
    expect(size.width).toBeCloseTo(210 * (72 / 25.4), 1)
    expect(size.height).toBeCloseTo(297 * (72 / 25.4), 1)
    const text = await contentText(bytes)
    // Must paint geometry (not an empty page from 1:1 Layout at origin).
    expect(text).toMatch(/ m/)
    expect(text).toMatch(/ l/)
  })

  it('frames an XCLIP’d INSERT by the clip window, not the full block AABB', async () => {
    // Model-space sheet: one XCLIP’d xref whose unclipped children span two
    // adjacent A0 sheets, while the keep-interior clip covers only the first.
    // Framing from entity.box used to MediaBox both sheets and truncate page 1.
    const insert = new AcPdfEntity()
    insert.entityType = 'INSERT'
    insert.userData = {
      spatialClip: {
        points: [
          { x: 0, y: 0 },
          { x: 1189, y: 0 },
          { x: 1189, y: 841 },
          { x: 0, y: 841 }
        ],
        displayBoundary: true
      }
    }
    insert.box.min.set(0, 0)
    insert.box.max.set(2400, 841)
    insert.addOp({
      kind: 'stroke',
      points: [0, 0, 2400, 841],
      style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
    })

    const bytes = await AcPdfDocumentWriter.write([insert], {
      insunits: 4,
      background: 'none',
      frameMode: 'union'
    })
    const size = await pageSize(bytes)
    const clipBox = new AcGeBox2d()
    clipBox.min.set(0, 0)
    clipBox.max.set(1189, 841)
    const oneSheet = computePageLayout(withFitSlack(clipBox), { insunits: 4 })
    // Must match one A0 sheet (±padding), not the two-sheet unclipped span.
    expect(size.width).toBeCloseTo(oneSheet.pageWidth, 0)
    expect(size.height).toBeCloseTo(oneSheet.pageHeight, 0)
    expect(size.width / size.height).toBeLessThan(2)
  })

  it('keeps neighboring XCLIP sheets despite dense title-block siblings (1F平面图_t3)', async () => {
    // Mirrors 1F平面图_t3: left + right keep-interior XCLIP windows, plus a
    // swarm of model-space title-block leaves whose centers sit inside the
    // left frame. Count-majority peeling used to MediaBox only that sidebar.
    const leftClip = {
      minX: 38071412,
      minY: 5171504,
      maxX: 38665912,
      maxY: 5592004
    }
    const rightClip = {
      minX: 38765912,
      minY: 5171504,
      maxX: 39360412,
      maxY: 5592004
    }
    const makeXclip = (
      minX: number,
      minY: number,
      maxX: number,
      maxY: number
    ) => {
      const insert = new AcPdfEntity()
      insert.entityType = 'INSERT'
      insert.userData = {
        spatialClip: {
          points: [
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: minX, y: maxY }
          ],
          displayBoundary: true
        }
      }
      insert.box.min.set(minX, minY)
      insert.box.max.set(maxX, maxY)
      insert.addOp({
        kind: 'stroke',
        points: [minX, minY, maxX, maxY],
        style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
      })
      return insert
    }
    const roots: AcPdfEntity[] = [
      makeXclip(leftClip.minX, leftClip.minY, leftClip.maxX, leftClip.maxY),
      makeXclip(rightClip.minX, rightClip.minY, rightClip.maxX, rightClip.maxY)
    ]
    for (let i = 0; i < 80; i++) {
      const x0 = 38628412 + (i % 8) * 400
      const y0 = 5176254 + Math.floor(i / 8) * 2000
      roots.push(entityWithBox(x0, y0, x0 + 300, y0 + 1500))
    }
    const bytes = await AcPdfDocumentWriter.write(roots, {
      insunits: 4,
      background: 'none'
    })
    const size = await pageSize(bytes)
    const bothSheets = new AcGeBox2d()
    bothSheets.min.set(leftClip.minX, leftClip.minY)
    bothSheets.max.set(rightClip.maxX, rightClip.maxY)
    const expected = computePageLayout(withFitSlack(bothSheets), {
      insunits: 4
    })
    // Soft-cap shrinks the huge survey MediaBox toward A0, but aspect must
    // stay landscape two-sheet (~2.8:1 before cap), not the tall sidebar
    // strip (~0.2) that count-majority peeling used to pick.
    expect(size.width / size.height).toBeGreaterThan(1.5)
    expect(size.width).toBeGreaterThan(expected.pageWidth * 0.35)
    expect(size.height).toBeGreaterThan(800)
  })

  it('frames using an explicit fitBox even when drawable union is huge', async () => {
    const entities = [
      entityWithBox(0, 0, 1, 1),
      entityWithBox(37500000, 3460000, 37501000, 3468000),
      entityWithBox(75000000, 0, 75000001, 1)
    ]
    const bytes = await AcPdfDocumentWriter.write(entities, {
      insunits: 6,
      background: 'none',
      fitBox: {
        min: { x: 37500000, y: 3460000 },
        max: { x: 37501000, y: 3468000 }
      }
    })
    const size = await pageSize(bytes)
    expect(size.height).toBeGreaterThan(2000)
    expect(size.width / size.height).toBeLessThan(4)
  })

  it('prefers explicit fitBox over Model-tab layoutPlot paper', async () => {
    // makeall-plus regression: Model page setup is portrait A4 while the
    // harness fitBox is landscape (~80×52). layoutPlot used to win and emit
    // a near-origin paper strip instead of the window.
    const entities = [
      entityWithBox(-10, -10, 60, 30),
      entityWithBox(0, 0, 1, 1)
    ]
    const fitBox = {
      min: { x: -12, y: -12 },
      max: { x: 68, y: 40 }
    }
    const bytes = await AcPdfDocumentWriter.write(entities, {
      insunits: 4,
      background: 'none',
      fitBox,
      layoutPlot: {
        widthMm: 210,
        heightMm: 297,
        paperUnits: 'mm',
        rotation: 0
      }
    })
    const size = await pageSize(bytes)
    const frame = new AcGeBox2d()
    frame.min.set(fitBox.min.x, fitBox.min.y)
    frame.max.set(fitBox.max.x, fitBox.max.y)
    const expected = computePageLayout(frame, { insunits: 4 })
    expect(size.width / size.height).toBeGreaterThan(1)
    expect(size.width).toBeCloseTo(expected.pageWidth, 0)
    expect(size.height).toBeCloseTo(expected.pageHeight, 0)
  })

  it('keeps small drawings in absolute coordinates', async () => {
    const bytes = await AcPdfDocumentWriter.write(
      [entityWithBox(10, 20, 110, 70)],
      { insunits: 4, background: 'none' }
    )
    const text = await contentText(bytes)
    expect(text).toContain('10 20 m')
    expect(text).toContain('110 70 l')
  })

  it('rebases survey coordinates so a sub-unit delta survives in the content stream', async () => {
    const x0 = 50_000_000
    const y0 = 3_000_000
    const entity = entityWithBox(x0, y0, x0 + 10, y0 + 0.25)
    const bytes = await AcPdfDocumentWriter.write([entity], {
      insunits: 4,
      background: 'none'
    })
    const text = await contentText(bytes)

    // World magnitudes must not appear as path operands. float32 ulp at 5e7
    // is 4, so the 0.25 rise would otherwise quantize into a large step.
    expect(text).not.toMatch(/50000000/)
    expect(text).not.toMatch(/3000000/)

    const move = text.match(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) m/)
    const line = text.match(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) l/)
    expect(move).not.toBeNull()
    expect(line).not.toBeNull()
    const x1 = Number(move![1])
    const y1 = Number(move![2])
    const x2 = Number(line![1])
    const y2 = Number(line![2])
    expect(Math.hypot(x2 - x1, y2 - y1)).toBeCloseTo(Math.hypot(10, 0.25), 6)
    expect(Math.abs(y2 - y1)).toBeCloseTo(0.25, 6)
    expect(
      Math.max(Math.abs(x1), Math.abs(y1), Math.abs(x2), Math.abs(y2))
    ).toBeLessThan(1e3)

    const cm = text.match(
      /(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?) 0 0 (-?\d+(?:\.\d+)?(?:e[+-]?\d+)?) (-?\d+(?:\.\d+)?(?:e[+-]?\d+)?) (-?\d+(?:\.\d+)?(?:e[+-]?\d+)?) cm/
    )
    expect(cm).not.toBeNull()
    const scale = Number(cm![1])
    const tx = Number(cm![3])
    const ty = Number(cm![4])
    const layout = computePageLayout(withFitSlack(entity.box), { insunits: 4 })
    const expected = mapDrawingToPage(layout, x0, y0)
    expect(x1 * scale + tx).toBeCloseTo(expected.x, 3)
    expect(y1 * scale + ty).toBeCloseTo(expected.y, 3)
  })

  it('drops binary float tails from path coordinates on a fitted large drawing', async () => {
    // Stays under the rebase threshold so the fractional tails would otherwise
    // be written verbatim, but wide enough that the page scale makes 1 unit
    // smaller than the 0.01 pt error budget.
    const minX = -900000.828049568
    const minY = -400000.62462289585
    const maxX = 900000.123456789
    const maxY = 400000.987654321
    const entity = entityWithBox(minX, minY, maxX, maxY)
    const layout = computePageLayout(entity.box, { insunits: 4 })
    expect(pdfCoordinateDecimals(layout.scale)).toBe(0)

    const bytes = await AcPdfDocumentWriter.write([entity], {
      insunits: 4,
      background: 'none'
    })
    const text = await contentText(bytes)
    expect(text).not.toContain('828049568')
    expect(text).not.toContain('62462289585')
    expect(text).toContain(`${Math.round(minX)} ${Math.round(minY)} m`)
    expect(text).toContain(`${Math.round(maxX)} ${Math.round(maxY)} l`)
  })
})

async function contentText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  const parts: string[] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) {
      continue
    }
    try {
      parts.push(new TextDecoder('latin1').decode(pako.inflate(obj.contents)))
    } catch {
      parts.push(new TextDecoder('latin1').decode(obj.contents))
    }
  }
  return parts.join('\n')
}
