import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import fontkit from '@pdf-lib/fontkit'
import { PDFDocument } from 'pdf-lib'

import { AcPdfFontManager } from '../src/pdf/AcPdfFontManager'
import type { AcPdfOp } from '../src/renderer/AcPdfStyle'

/**
 * Drawings reference one face through many names (style fonts, aliases,
 * `findAndReplaceFont` substitutes). Each name used to decode, parse and
 * embed its own copy of the program — a 12MB CJK face ended up resident ~18
 * times and embedded once per alias.
 */
function resolveLatinFont(): Uint8Array | undefined {
  const candidates = [
    join(process.cwd(), '../cad-viewer-nextjs-demo/cad-data/fonts/arial.woff'),
    join(process.cwd(), '../cad-data/fonts/arial.woff'),
    join(
      __dirname,
      '../../../../cad-viewer-nextjs-demo/cad-data/fonts/arial.woff'
    ),
    join(__dirname, '../../../../cad-data/fonts/arial.woff'),
    '/System/Library/Fonts/Supplemental/Arial.ttf',
    'C:/Windows/Fonts/arial.ttf'
  ]
  for (const path of candidates) {
    if (existsSync(path)) {
      return new Uint8Array(readFileSync(path))
    }
  }
  return undefined
}

function textOp(
  text: string,
  font: string
): Extract<AcPdfOp, { kind: 'text' }> {
  return {
    kind: 'text',
    text,
    hex: '',
    font,
    size: 12,
    x: 0,
    y: 0,
    angleDeg: 0,
    hScale: 1,
    style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1 }
  }
}

describe('AcPdfFontManager font program dedup', () => {
  const fontBytes = resolveLatinFont()
  const fontIt = fontBytes ? it : it.skip

  afterEach(() => {
    jest.restoreAllMocks()
  })

  fontIt('parses and embeds one program shared by every alias', async () => {
    const bytes = fontBytes!
    const copy = new Uint8Array(bytes)
    const create = jest.spyOn(fontkit, 'create')
    const fonts = new AcPdfFontManager(async name =>
      name === 'copy' ? copy : bytes
    )
    for (const name of ['arial', 'standard', 'copy']) {
      expect(await fonts.load(name)).toBe(true)
    }
    expect(create).toHaveBeenCalledTimes(1)

    const doc = await PDFDocument.create()
    const embedFont = jest.spyOn(doc, 'embedFont')
    const ops = [
      textOp('Alpha', 'arial'),
      textOp('Beta', 'standard'),
      textOp('Gamma', 'copy')
    ]
    await Promise.all(ops.map(op => fonts.embedOp(doc, op)))

    expect(embedFont).toHaveBeenCalledTimes(1)
    // pdf-lib reuses the font already parsed for layout instead of copying
    // and parsing the program again.
    expect(create).toHaveBeenCalledTimes(1)
    expect(ops.every(op => op.hex.length > 0)).toBe(true)

    const resources = ['arial', 'standard', 'copy'].map(name =>
      fonts.resourceFor(name)
    )
    expect(resources[0]).toBeDefined()
    for (const resource of resources) {
      expect(resource).toEqual(resources[0])
    }
    await fonts.finalize()
  })

  it('keeps distinct programs apart', async () => {
    const a = new Uint8Array([1, 2, 3, 4])
    const b = new Uint8Array([1, 2, 3, 5])
    const fonts = new AcPdfFontManager(async name => (name === 'a' ? a : b))
    // Neither blob is a font: both fail independently instead of the second
    // name inheriting the first one's (negative) result by length.
    expect(await fonts.load('a')).toBe(false)
    expect(await fonts.load('b')).toBe(false)
    expect(fonts.isSettled('b')).toBe(true)
  })
})
