import { AcCmColor, type AcGiMTextData } from '@mlightcad/data-model'
import { MTextColor } from '@mlightcad/mtext-parser'
import type { ColorSettings, StyleManager } from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

let mockKeepsGlyphColor = false

/**
 * Lays out the text `\C0;A` as one TrueType glyph (a mesh) and one SHX stroke,
 * no fonts needed. Glyphs from the worker also carry their inline color.
 */
jest.mock('@mlightcad/mtext-renderer', () => ({
  ...jest.requireActual('@mlightcad/mtext-renderer'),
  UnifiedRenderer: class {
    private styles!: StyleManager
    setFontUrl() {}
    setDefaultMode() {}
    async setDefaultFonts() {}
    setStyleManager(styles: StyleManager) {
      this.styles = styles
    }
    syncRenderMText(_data: unknown, _style: unknown, colors: ColorSettings) {
      const inline = { ...colors, color: new MTextColor(0) }
      const text = new THREE.Group() as THREE.Group & { box: THREE.Box3 }
      text.box = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 0))
      const stroke = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(1, 1, 0)
      ])
      text.add(
        new THREE.Mesh(
          new THREE.PlaneGeometry(1, 1),
          this.styles.getMeshBasicMaterial(inline)
        ),
        new THREE.LineSegments(stroke, this.styles.getLineBasicMaterial(inline))
      )
      if (mockKeepsGlyphColor) {
        for (const glyph of text.children) {
          glyph.userData.mtextColor = new MTextColor(0)
        }
      }
      return text
    }
  }
}))

import { AcTrMText } from '../src/object/AcTrMText'
import { AcTrMTextRenderer } from '../src/renderer/AcTrMTextRenderer'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util/AcTrEntityTraitsUtil'
import { AcTrMTextColorUtil } from '../src/util/AcTrMTextColorUtil'
import { getSceneDrawableUserData } from '../src/util/AcTrObjectUserData'

const DARK = 0x000000
const LIGHT = 0xffffff
const WHITE = 0xffffff
const BLACK = 0x000000
const RED = 0xff0000

const aci = (index: number) => {
  const color = new AcCmColor()
  color.colorIndex = index
  return color
}
const rgb = (value: number) => new AcCmColor().setRGBValue(value)

function createDrawing(background: number) {
  const styles = new AcTrStyleManager()
  styles.currentBackgroundColor = background
  const context = new AcTrRenderContext(styles)
  context.database = {
    tables: { layerTable: { getAt: () => ({ color: aci(3) }) } }
  } as never
  AcTrMTextRenderer.getInstance().overrideStyleManager(styles)
  /** `isColorByLayer`: the text is ByLayer on layer 0, otherwise blue. */
  const createText = (byBlockColor?: AcCmColor, isColorByLayer = false) =>
    new AcTrMText(
      {
        text: '\\C0;A',
        height: 1,
        position: { x: 0, y: 0, z: 0 }
      } as unknown as AcGiMTextData,
      {
        ...AcTrSubEntityTraitsUtil.createDefaultTraits(),
        color: aci(isColorByLayer ? 7 : 5),
        isColorByLayer,
        layer: '0',
        byBlockColor
      },
      { font: 'simsun', widthFactor: 1 } as never,
      context,
      true
    )
  return { styles, createText }
}

/** Colors on the canvas: [TrueType, SHX]. */
function colorsOf(text: THREE.Object3D): number[] {
  const colors: number[] = []
  text.traverse(object => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments))
      return
    const material = object.material as THREE.MeshBasicMaterial
    const packed = object.geometry.getAttribute('color')
    colors.push(
      material.vertexColors && packed
        ? new THREE.Color().fromBufferAttribute(packed, 0).getHex()
        : material.color.getHex()
    )
  })
  return colors
}

/** Whether both glyphs have this color. One step per channel is not visible. */
function expectColor(text: THREE.Object3D, color: number) {
  const colors = colorsOf(text)
  expect(colors).toHaveLength(2)
  for (const drawn of colors) {
    for (const shift of [16, 8, 0]) {
      const channel = (value: number) => (value >> shift) & 0xff
      expect(Math.abs(channel(drawn) - channel(color))).toBeLessThanOrEqual(1)
    }
  }
}

beforeAll(() => {
  AcTrMTextRenderer.getInstance().setRenderMode('main')
  AcTrMTextRenderer.getInstance().initialize()
})

describe.each([
  ['main thread', false],
  ['worker', true]
])('inline \\C0 of MTEXT laid out by the %s', (_mode, keepsGlyphColor) => {
  beforeEach(() => {
    mockKeepsGlyphColor = keepsGlyphColor
  })

  // [block reference, its color, on a dark canvas, on a light canvas]
  const cases: [string, AcCmColor | undefined, number, number][] = [
    ['no block reference', undefined, WHITE, BLACK],
    ['a red one', aci(1), RED, RED],
    ['one of color 7', new AcCmColor().setForeground(), WHITE, BLACK],
    ['one of color 255', aci(255), WHITE, WHITE],
    ['a true color white one', rgb(WHITE), WHITE, WHITE],
    ['a true color black one', rgb(BLACK), BLACK, BLACK],
    ['a ByBlock one', new AcCmColor().setByBlock(), WHITE, BLACK],
    ['one on an unknown layer', new AcCmColor().setByLayer(), WHITE, BLACK]
  ]

  it.each(cases)('has the color of %s', (_name, color, onDark, onLight) => {
    const dark = createDrawing(DARK)
    const text = dark.createText(color)
    text.syncDraw()
    expectColor(text, onDark)

    dark.styles.currentBackgroundColor = LIGHT
    expectColor(text, onLight)
    text.refreshTextMaterials()
    expectColor(text, onLight)

    const light = createDrawing(LIGHT).createText(color)
    light.syncDraw()
    expectColor(light, onLight)
  })

  it('is kept by copies of a block template', () => {
    const template = createDrawing(DARK).createText(aci(1))
    const copy = template.fastDeepClone().fastDeepClone()
    copy.syncDraw()
    expectColor(copy, RED)
  })

  it('is kept when the text takes its own color from the insert layer', () => {
    const text = createDrawing(DARK).createText(aci(1), true)
    const insert = new THREE.Group()
    insert.userData.layerName = 'GREEN'
    insert.add(text)
    text.syncDraw()
    expectColor(text, RED)
    text.refreshTextMaterials()
    expectColor(text, RED)
  })

  it('does not change when the color it was given is reused', () => {
    const color = rgb(RED)
    const text = createDrawing(DARK).createText(color)
    color.setRGBValue(0x0000ff)
    const copy = text.fastDeepClone()
    for (const drawn of [text, copy]) {
      drawn.refreshTextMaterials()
      drawn.syncDraw()
      expectColor(drawn, RED)
    }
  })
})

it('inline \\C0 keeps the block color when a batch refreshes its glyphs', () => {
  const { styles } = createDrawing(DARK)
  const traits = {
    ...AcTrSubEntityTraitsUtil.createDefaultTraits(),
    color: aci(5),
    byBlockColor: rgb(RED)
  }
  const points = [new THREE.Vector3(), new THREE.Vector3(1, 1, 0)]
  const white = { ...traits, color: rgb(WHITE) }
  const glyphs = [
    new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      styles.getMTextFillMaterial(white)
    ),
    // A stroke whose material takes the color from the vertices.
    new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(points),
      styles.getLineMaterial(white)
    )
  ]
  const text = new THREE.Group()
  for (const glyph of glyphs) {
    glyph.userData.mtextColor = new MTextColor(0)
    AcTrMTextColorUtil.storeTextEntityTraitsOnDrawable(glyph, traits)
    text.add(glyph)
  }
  traits.byBlockColor.setRGBValue(WHITE)

  for (const glyph of glyphs) {
    const stored = getSceneDrawableUserData(glyph).textEntityTraits!
    AcTrMTextColorUtil.rematerializeTextHierarchy(glyph, stored, styles)
  }
  expectColor(text, RED)
})
