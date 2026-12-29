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

/** Provider that still returns a field background, as it did in 1.9. */
function glyphProvider(): AcPdfGlyphProvider {
  return {
    renderMText: jest.fn(async (data: AcGiMTextData) => {
      const result = {
        primitives: {
          triangles: new Float32Array([0, 0, 2, 0, 1, 1]),
          polylines: new Float32Array(0)
        },
        box: { min: { x: 0, y: 0 }, max: { x: 2, y: 1 } },
        actualText: data.text ?? '',
        background: [-0.5, -0.7, 2.5, -0.7, 2.5, 2.7, -0.5, 2.7]
      }
      return result
    }),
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

function boxOf(entity: AcPdfEntity) {
  const { min, max } = entity.box
  return [min.x, min.y, max.x, max.y]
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

// AutoCAD shows field values on gray (FIELDDISPLAY), but does not plot the gray.
describe('PDF field shading', () => {
  it('writes vector field text like ordinary text', async () => {
    const provider = glyphProvider()
    const renderer = new AcPdfRenderer()
    renderer.configureExport({
      glyphProvider: provider,
      textMode: 'vector',
      background: 'none',
      title: 'field-vector'
    })
    const plain = renderer.mtext(makeText(), style)
    const field = renderer.mtext(makeText(true), style)
    await renderer.awaitPending()

    expect(collectOps(field).map(op => op.kind)).toEqual(['triangles'])
    expect(collectOps(field)).toEqual(collectOps(plain))
    expect(boxOf(field)).toEqual([10, 20, 12, 21])
    expect(boxOf(field)).toEqual(boxOf(plain))
    // Same letters, so the field text reuses the glyphs of the plain one.
    expect(provider.renderMText).toHaveBeenCalledTimes(1)
  })

  const fontBytes = resolveLatinFont()
  const fontIt = fontBytes ? it : it.skip

  fontIt('writes real PDF text of a field like ordinary text', async () => {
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

    expect(collectOps(field).map(op => op.kind)).toEqual(['text'])
    expect(collectOps(field)).toEqual(collectOps(plain))
    expect(boxOf(field)).toEqual(boxOf(plain))
  })
})
