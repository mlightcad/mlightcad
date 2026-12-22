import { existsSync, readFileSync } from 'node:fs'

import {
  type AcGiMTextData,
  AcGiMTextFlowDirection,
  type AcGiTextStyle
} from '@mlightcad/data-model'

import { AcPdfFontManager } from '../src/pdf/AcPdfFontManager'
import type { AcPdfEntity } from '../src/renderer/AcPdfEntity'
import { AcPdfRenderer } from '../src/renderer/AcPdfRenderer'
import type { AcPdfOp } from '../src/renderer/AcPdfStyle'
import type { AcPdfGlyphProvider } from '../src/text/AcPdfGlyphProvider'

const style: AcGiTextStyle = {
  name: 'Standard',
  standardFlag: 0,
  fixedTextHeight: 0,
  widthFactor: 1,
  obliqueAngle: 0,
  textGenerationFlag: 0,
  lastHeight: 2,
  font: 'arial',
  bigFont: ''
}

const GRAY = 0xc0 / 0xff

function makeText(hasFields?: boolean): AcGiMTextData {
  return {
    text: 'makeall.dwg',
    height: 2,
    width: Infinity,
    widthFactor: 1,
    position: { x: 10, y: 20, z: 0 },
    rotation: 0,
    drawingDirection: AcGiMTextFlowDirection.LEFT_TO_RIGHT,
    attachmentPoint: 1,
    hasFields
  }
}

function glyphProvider(): AcPdfGlyphProvider {
  return {
    async renderMText(data) {
      return {
        primitives: {
          triangles: new Float32Array([0, 0, 2, 0, 1, 1]),
          polylines: new Float32Array(0)
        },
        box: { min: { x: 0, y: 0 }, max: { x: 2, y: 1 } },
        actualText: data.text ?? '',
        background: data.hasFields
          ? [-0.5, -0.7, 2.5, -0.7, 2.5, 2.7, -0.5, 2.7]
          : undefined
      }
    },
    async renderShape() {
      return {
        primitives: {
          triangles: new Float32Array(0),
          polylines: new Float32Array(0)
        },
        box: { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } }
      }
    }
  }
}

function collectOps(entity: AcPdfEntity): AcPdfOp[] {
  const ops: AcPdfOp[] = []
  entity.forEachOp(op => ops.push(op))
  return ops
}

function expectGrayFill(op: AcPdfOp | undefined) {
  expect(op?.kind).toBe('fill')
  const fill = op as Extract<AcPdfOp, { kind: 'fill' }>
  expect(fill.style.rgb.r).toBeCloseTo(GRAY)
  expect(fill.style.rgb.g).toBeCloseTo(GRAY)
  expect(fill.style.rgb.b).toBeCloseTo(GRAY)
  return fill
}

function resolveLatinFont(): Uint8Array | undefined {
  for (const path of [
    '/System/Library/Fonts/Supplemental/Arial.ttf',
    'C:/Windows/Fonts/arial.ttf'
  ]) {
    if (existsSync(path)) {
      return new Uint8Array(readFileSync(path))
    }
  }
  return undefined
}

describe('PDF field shading', () => {
  it('paints the glyph provider background under vector field text', async () => {
    const renderer = new AcPdfRenderer()
    renderer.configureExport({
      glyphProvider: glyphProvider(),
      textMode: 'vector',
      background: 'none',
      title: 'field-vector'
    })
    const plain = renderer.mtext(makeText(), style)
    const field = renderer.mtext(makeText(true), style)
    await renderer.awaitPending()

    expect(collectOps(plain).map(op => op.kind)).toEqual(['triangles'])
    const ops = collectOps(field)
    expect(ops.map(op => op.kind)).toEqual(['fill', 'triangles'])
    expectGrayFill(ops[0])
    expect(field.box.min.y).toBeCloseTo(20 - 0.7)
    expect(field.box.max.y).toBeCloseTo(20 + 2.7)
  })

  const fontBytes = resolveLatinFont()
  const fontIt = fontBytes ? it : it.skip

  fontIt('paints a line-height background before real PDF text', async () => {
    const fonts = new AcPdfFontManager(async () => fontBytes)
    await fonts.load('arial')
    const renderer = new AcPdfRenderer()
    renderer.configureExport({
      textMode: 'text',
      background: 'none',
      title: 'field-text'
    })
    renderer.textFontManager = fonts

    const plain = renderer.mtext(makeText(), style)
    const field = renderer.mtext(makeText(true), style)
    await renderer.awaitPending()

    expect(collectOps(plain).some(op => op.kind === 'fill')).toBe(false)
    const ops = collectOps(field)
    expect(ops[0]?.kind).toBe('fill')
    expect(ops.slice(1).every(op => op.kind !== 'fill')).toBe(true)
    expect(ops.some(op => op.kind === 'text')).toBe(true)
    const loop = expectGrayFill(ops[0]).loops[0]
    const ys = loop.filter((_, i) => i % 2 === 1)
    const xs = loop.filter((_, i) => i % 2 === 0)
    const text = ops.find(op => op.kind === 'text') as Extract<
      AcPdfOp,
      { kind: 'text' }
    >
    // Height 2: the shading spans baseline - 2/3 .. baseline + 8/3.
    expect(Math.min(...ys)).toBeCloseTo(text.y - 2 / 3)
    expect(Math.max(...ys)).toBeCloseTo(text.y + 8 / 3)
    expect(Math.min(...xs)).toBeCloseTo(text.x - 2 / 16)
  })
})
