import { AcCmColor, type AcGiMTextData } from '@mlightcad/data-model'
import type { ColorSettings, StyleManager } from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

/** Lays out one TrueType glyph (a mesh) and one SHX stroke, no fonts needed. */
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
      const text = new THREE.Group() as THREE.Group & { box: THREE.Box3 }
      text.box = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 0))
      const stroke = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(1, 1, 0)
      ])
      text.add(
        new THREE.Mesh(
          new THREE.PlaneGeometry(1, 1),
          this.styles.getMeshBasicMaterial(colors)
        ),
        new THREE.LineSegments(stroke, this.styles.getLineBasicMaterial(colors))
      )
      return text
    }
  }
}))

import { AcTrMText } from '../src/object/AcTrMText'
import { AcTrMTextRenderer } from '../src/renderer/AcTrMTextRenderer'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util/AcTrEntityTraitsUtil'

const DARK = 0x000000
const LIGHT = 0xffffff
const WHITE = 0xffffff
const BLACK = 0x000000
const GREEN = 0x00ff00
const RED = 0xff0000

function aci(index: number): AcCmColor {
  const color = new AcCmColor()
  if (index === 7) {
    color.setForeground()
  } else {
    color.colorIndex = index
  }
  return color
}

function layerColors(): Record<string, AcCmColor> {
  return {
    '0': aci(7),
    GREEN: aci(3),
    ACI7: aci(7),
    ACI255: aci(255),
    TRUE_WHITE: new AcCmColor().setRGBValue(WHITE),
    TRUE_BLACK: new AcCmColor().setRGBValue(BLACK)
  }
}

/** Draws text the way `worldDraw` hands it over: ByLayer already resolved. */
class Drawing {
  readonly styles = new AcTrStyleManager()
  private readonly layers = layerColors()
  private readonly context = new AcTrRenderContext(this.styles)

  constructor(background: number) {
    this.styles.currentBackgroundColor = background
    this.context.database = {
      tables: {
        layerTable: { getAt: (name: string) => ({ color: this.layers[name] }) }
      }
    } as never
    AcTrMTextRenderer.getInstance().overrideStyleManager(this.styles)
  }

  text(layer: string, explicitColor?: AcCmColor): AcTrMText {
    const text = new AcTrMText(
      {
        text: 'A',
        height: 1,
        position: { x: 0, y: 0, z: 0 }
      } as unknown as AcGiMTextData,
      {
        ...AcTrSubEntityTraitsUtil.createDefaultTraits(),
        color: (explicitColor ?? this.layers[layer]).clone(),
        isColorByLayer: explicitColor == null,
        layer
      },
      { font: 'simsun', widthFactor: 1 } as never,
      this.context,
      true
    )
    text.layerName = layer
    return text
  }

  /** Puts a copy of `template` into an insert, as block references do. */
  insert(template: AcTrMText, layer: string): AcTrMText {
    const copy = template.fastDeepClone()
    const insert = new THREE.Group()
    insert.userData.layerName = layer
    insert.add(copy)
    copy.syncDraw()
    return copy
  }

  setLayerColor(layer: string, color: AcCmColor) {
    this.layers[layer] = color
    this.styles.updateLayerMaterial(layer, { layer, color })
  }
}

/** Colors on the canvas: [TrueType, SHX]. */
function colorsOf(text: AcTrMText): number[] {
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

describe('layer color of MTEXT', () => {
  beforeAll(() => {
    AcTrMTextRenderer.getInstance().setRenderMode('main')
    AcTrMTextRenderer.getInstance().initialize()
  })

  // [layer, color on a dark canvas, color on a light canvas]
  const cases: [string, number, number][] = [
    ['GREEN', GREEN, GREEN],
    ['ACI7', WHITE, BLACK],
    ['ACI255', WHITE, WHITE],
    ['TRUE_WHITE', WHITE, WHITE],
    ['TRUE_BLACK', BLACK, BLACK]
  ]

  describe('outside blocks', () => {
    it.each(cases)('is kept on layer %s', (layer, onDark, onLight) => {
      const dark = new Drawing(DARK).text(layer)
      dark.syncDraw()
      expect(colorsOf(dark)).toEqual([onDark, onDark])

      const light = new Drawing(LIGHT).text(layer)
      light.syncDraw()
      expect(colorsOf(light)).toEqual([onLight, onLight])
    })

    it.each(cases)(
      'is kept on layer %s when the background is switched',
      (layer, onDark, onLight) => {
        const drawing = new Drawing(DARK)
        const text = drawing.text(layer)
        text.syncDraw()

        drawing.styles.currentBackgroundColor = LIGHT
        text.refreshTextMaterials()
        expect(colorsOf(text)).toEqual([onLight, onLight])

        drawing.styles.currentBackgroundColor = DARK
        text.refreshTextMaterials()
        expect(colorsOf(text)).toEqual([onDark, onDark])
      }
    )

    it.each(cases)(
      'of layer %s is kept until REGEN when the layer gets a new color',
      (layer, onDark) => {
        const drawing = new Drawing(DARK)
        const text = drawing.text(layer)
        text.syncDraw()

        drawing.setLayerColor(layer, aci(1))
        expect(colorsOf(text)).toEqual([onDark, onDark])

        const regenerated = drawing.text(layer)
        regenerated.syncDraw()
        expect(colorsOf(regenerated)).toEqual([RED, RED])
      }
    )
  })

  describe('in a block, on layer 0', () => {
    it('is the color of each insert layer', () => {
      const drawing = new Drawing(DARK)
      const template = drawing.text('0')

      expect(colorsOf(drawing.insert(template, 'GREEN'))).toEqual([
        GREEN,
        GREEN
      ])
      expect(colorsOf(drawing.insert(template, '0'))).toEqual([WHITE, WHITE])
      expect(colorsOf(drawing.insert(template, 'ACI255'))).toEqual([
        WHITE,
        WHITE
      ])
    })

    it('follows a new color of the insert layer', () => {
      const drawing = new Drawing(DARK)
      for (const layer of ['GREEN', 'ACI7', 'ACI255', 'TRUE_WHITE']) {
        const text = drawing.insert(drawing.text('0'), layer)

        drawing.setLayerColor(layer, aci(1))

        expect(colorsOf(text)).toEqual([RED, RED])
      }
    })

    it('follows the background on a layer with ACI 7', () => {
      const drawing = new Drawing(DARK)
      const text = drawing.insert(drawing.text('0'), 'ACI7')

      drawing.styles.currentBackgroundColor = LIGHT

      expect(colorsOf(text)).toEqual([BLACK, BLACK])
    })

    it.each([7, 3])('is not applied to explicit ACI %i text', index => {
      const drawing = new Drawing(DARK)
      const color = index === 7 ? WHITE : GREEN
      const outside = drawing.text('ACI255', aci(index))
      outside.syncDraw()
      const text = drawing.insert(drawing.text('0', aci(index)), 'ACI255')

      drawing.setLayerColor('ACI255', aci(1))

      expect(colorsOf(text)).toEqual([color, color])
      expect(colorsOf(outside)).toEqual([color, color])
    })
  })
})
