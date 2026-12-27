import { AcCmColor } from '@mlightcad/data-model'
import type { ColorSettings, MTextObject } from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

const mockGlyphLayers: string[] = []

jest.mock('../src/renderer/AcTrMTextRenderer', () => ({
  AcTrMTextRenderer: {
    getInstance: jest.fn(() => ({
      getMeshGlyphInstancing: () => true,
      removeMeshGlyphSourceInstances: jest.fn(),
      enqueueMeshGlyphPlacementsFromObject: (
        _object: THREE.Object3D,
        meta: { layerName: string }
      ) => {
        mockGlyphLayers.push(meta.layerName)
        return 1
      }
    }))
  }
}))

import type { AcTrBatchDrawPolicy } from '../src/draw/AcTrBatchDrawPolicy'
import { AcTrGlyphEntity } from '../src/object/AcTrGlyphEntity'
import type { AcTrMTextRenderer } from '../src/renderer/AcTrMTextRenderer'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util/AcTrEntityTraitsUtil'

const unbatchPolicy: AcTrBatchDrawPolicy = {
  resolveDrawMode: () => 'unbatch'
}

const LAYER_COLORS: Record<string, number> = { '0': 7, GREEN: 3, BLUE: 5 }

function aci(index: number): AcCmColor {
  const color = new AcCmColor()
  if (index === 7) {
    color.setForeground()
  } else {
    color.colorIndex = index
  }
  return color
}

function createContext(): AcTrRenderContext {
  const context = new AcTrRenderContext(new AcTrStyleManager(), unbatchPolicy)
  context.database = {
    tables: {
      layerTable: {
        getAt: (name: string) =>
          name in LAYER_COLORS ? { color: aci(LAYER_COLORS[name]) } : undefined
      }
    }
  } as never
  return context
}

/** Text as `worldDraw` creates it: a ByLayer color arrives already resolved. */
class AcTrTestGlyphEntity extends AcTrGlyphEntity {
  /** Color settings handed to the mtext-renderer by the last draw. */
  drawnWith?: ColorSettings

  constructor(layer: string, explicitColor?: number) {
    super(
      createContext(),
      {
        ...AcTrSubEntityTraitsUtil.createDefaultTraits(),
        color: aci(explicitColor ?? LAYER_COLORS[layer]),
        isColorByLayer: explicitColor == null,
        layer
      },
      { font: 'simsun', widthFactor: 1 } as never
    )
    this.layerName = layer
    this.userData.meshGlyphBatchObjectId = 'INSERT'
  }

  protected getDrawPosition() {
    return { x: 0, y: 0, z: 0 }
  }

  protected renderSync(_renderer: AcTrMTextRenderer): MTextObject {
    this.drawnWith = this._colorSettings
    const rendered = new THREE.Group() as THREE.Group & { box: THREE.Box3 }
    rendered.box = new THREE.Box3()
    return rendered as unknown as MTextObject
  }

  protected async renderAsync(
    renderer: AcTrMTextRenderer
  ): Promise<MTextObject> {
    return this.renderSync(renderer)
  }

  protected describeRenderFailure() {
    return 'test'
  }
}

/** Puts `glyph` into containers on the given layers, the innermost first. */
function insertInto(glyph: THREE.Object3D, ...layers: string[]) {
  let child = glyph
  for (const layer of layers) {
    const container = new THREE.Group()
    container.userData.layerName = layer
    container.add(child)
    child = container
  }
}

describe('AcTrGlyphEntity layer inside a block insert', () => {
  beforeEach(() => {
    mockGlyphLayers.length = 0
  })

  it.each([
    ['on the insert layer', '0', ['GREEN'], 'GREEN'],
    ['through a nested insert on layer 0', '0', ['0', 'GREEN'], 'GREEN'],
    ['through a group without a layer', '0', ['', 'GREEN'], 'GREEN'],
    ['of a nested insert on its own layer', '0', ['BLUE', 'GREEN'], 'BLUE'],
    ['on layer 0 for an insert on layer 0', '0', ['0'], '0'],
    ['on its own layer', 'BLUE', ['GREEN'], 'BLUE'],
    ['on layer 0 outside blocks', '0', [], '0']
  ])('displays text %s', async (_case, layer, inserts, expected) => {
    const sync = new AcTrTestGlyphEntity(layer)
    insertInto(sync, ...inserts)
    sync.syncDraw()

    const async = new AcTrTestGlyphEntity(layer)
    insertInto(async, ...inserts)
    await async.asyncDraw()

    expect(mockGlyphLayers).toEqual([expected, expected])
    for (const { drawnWith } of [sync, async]) {
      expect(drawnWith?.layer).toBe(expected)
      // Symbolic ByLayer only where the layer has changed.
      expect(drawnWith?.color.aci).toBe(
        expected === layer ? LAYER_COLORS[layer] : 256
      )
      expect(drawnWith?.byLayerColor).toBe(aci(LAYER_COLORS[expected]).RGB)
    }
  })

  it('displays a part drawn without a layer on the layer of its container', () => {
    const glyph = new AcTrTestGlyphEntity('0')
    delete glyph.userData.layerName
    insertInto(glyph, 'GREEN')

    glyph.syncDraw()

    expect(mockGlyphLayers).toEqual(['GREEN'])
  })

  it('keeps the insert layer color when redrawn after a material refresh', async () => {
    const glyph = new AcTrTestGlyphEntity('0')
    insertInto(glyph, 'GREEN')
    glyph.syncDraw()

    glyph.refreshTextMaterials()
    await glyph.asyncDraw()

    expect(glyph.drawnWith?.layer).toBe('GREEN')
    expect(glyph.drawnWith?.byLayerColor).toBe(aci(LAYER_COLORS.GREEN).RGB)
  })

  it('keeps an explicit color, ACI 7 included', () => {
    for (const color of [7, 6]) {
      const glyph = new AcTrTestGlyphEntity('0', color)
      insertInto(glyph, 'GREEN')

      glyph.syncDraw()

      expect(glyph.drawnWith?.color.aci).toBe(color)
    }
    expect(mockGlyphLayers).toEqual(['GREEN', 'GREEN'])
  })

  it('keeps the layer color of table cell text displayed with the table', () => {
    const glyph = new AcTrTestGlyphEntity('BLUE')
    // AcDbTable moves everything it draws to its own layer.
    glyph.layerName = 'GREEN'
    insertInto(glyph, 'GREEN')

    glyph.syncDraw()

    expect(mockGlyphLayers).toEqual(['GREEN'])
    expect(glyph.drawnWith?.byLayerColor).toBe(aci(5).RGB)
  })

  it('does not share linetype glyphs between inserts on different layers', () => {
    const [green, alsoGreen, blue] = ['GREEN', 'GREEN', 'BLUE'].map(layer => {
      const glyph = new AcTrTestGlyphEntity('0')
      insertInto(glyph, layer)
      return glyph.glyphStyleShareKey
    })

    expect(alsoGreen).toBe(green)
    expect(blue).not.toBe(green)

    // Layer 0 has ACI 7, but only the ByLayer glyph takes the insert color.
    const explicit = new AcTrTestGlyphEntity('0', 7)
    insertInto(explicit, 'GREEN')
    expect(explicit.glyphStyleShareKey).not.toBe(green)
  })
})
