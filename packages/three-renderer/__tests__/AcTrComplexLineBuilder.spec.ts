import { FontManager } from '@mlightcad/mtext-renderer'
import * as THREE from 'three'

import { AcTrBatchedGroup } from '../src/batch/AcTrBatchedGroup'
import {
  buildComplexLineTypeGeometry,
  estimateComplexLineTypeCycles,
  MAX_COMPLEX_LINETYPE_CYCLES,
  resolveLinetypeEmbeddedText
} from '../src/linetype/AcTrComplexLineBuilder'
import { AcTrEntity } from '../src/object/AcTrEntity'
import { AcTrGlyphEntity } from '../src/object/AcTrGlyphEntity'
import { AcTrLine } from '../src/object/AcTrLine'
import { AcTrMText } from '../src/object/AcTrMText'
import { AcTrMTextRenderer } from '../src/renderer/AcTrMTextRenderer'
import { AcTrRenderContext } from '../src/renderer/AcTrRenderContext'
import { AcTrSubEntityTraitsUtil } from '../src/util'

describe('resolveLinetypeEmbeddedText', () => {
  it('keeps non-blank pattern text', () => {
    expect(resolveLinetypeEmbeddedText('GAS', 'GAS  - GAS -')).toBe('GAS')
  })

  it('falls back to the first description segment when text is blank', () => {
    expect(
      resolveLinetypeEmbeddedText(' ', '6" VCP C700  - 6" VCP C700 - 6" V')
    ).toBe('6" VCP C700')
  })
})

describe('buildComplexLineTypeGeometry', () => {
  it('expands text linetypes into stroke children and glyph shells', () => {
    const context = new AcTrRenderContext()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineType = {
      ...traits.lineType,
      name: 'GAS',
      pattern: [
        { elementLength: 4, elementTypeFlag: 0 },
        { elementLength: -2, elementTypeFlag: 0 },
        {
          elementLength: -1,
          elementTypeFlag: 2,
          text: 'GAS',
          scale: 0.1,
          rotation: 0
        }
      ],
      totalPatternLength: 7
    }

    const line = new AcTrLine(
      [
        { x: 0, y: 0, z: 0 },
        { x: 30, y: 0, z: 0 }
      ],
      traits,
      context
    )

    expect(line.hasComplexLinetypeGlyphs).toBe(true)
    expect(line.children.length).toBeGreaterThan(1)

    let glyphCount = 0
    let strokeCount = 0
    line.traverse(child => {
      if (child instanceof AcTrGlyphEntity) {
        glyphCount++
      } else if (
        child !== line &&
        (child instanceof THREE.LineSegments ||
          (child as { isLineSegments2?: boolean }).isLineSegments2 ||
          (child as THREE.Mesh).isMesh)
      ) {
        strokeCount++
      }
    })
    expect(glyphCount).toBeGreaterThan(0)
    expect(strokeCount).toBeGreaterThan(0)
  })

  it('uses description when LibreDWG returns a blank text dash', () => {
    const context = new AcTrRenderContext()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineType = {
      ...traits.lineType,
      name: 'VCP C700 6 inch',
      description: '6" VCP C700  - 6" VCP C700 - 6" V',
      pattern: [
        { elementLength: 1.05, elementTypeFlag: 0 },
        {
          elementLength: -0.6,
          elementTypeFlag: 2,
          text: ' ',
          scale: 0.1
        },
        { elementLength: -0.6, elementTypeFlag: 0 }
      ],
      totalPatternLength: 2.25
    }

    const line = new AcTrLine(
      [
        { x: 0, y: 0, z: 0 },
        { x: 20, y: 0, z: 0 }
      ],
      traits,
      context
    )

    expect(line.hasComplexLinetypeGlyphs).toBe(true)
    let found = ''
    line.traverse(child => {
      if (child instanceof AcTrMText) {
        found = (child as unknown as { _text: { text: string } })._text.text
      }
    })
    expect(found).toBe('6" VCP C700')
  })

  it('returns false for simple dash patterns', () => {
    const context = new AcTrRenderContext()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineType = {
      ...traits.lineType,
      pattern: [
        { elementLength: 5, elementTypeFlag: 0 },
        { elementLength: -2, elementTypeFlag: 0 }
      ]
    }
    const entity = new AcTrEntity(context)
    expect(
      buildComplexLineTypeGeometry(
        entity,
        [
          { x: 0, y: 0, z: 0 },
          { x: 10, y: 0, z: 0 }
        ],
        traits,
        context
      )
    ).toBe(false)
  })

  it('reports pending drawable until complex glyphs are drawn', () => {
    const context = new AcTrRenderContext()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineType = {
      ...traits.lineType,
      name: 'GAS',
      pattern: [
        { elementLength: 4, elementTypeFlag: 0 },
        { elementLength: -2, elementTypeFlag: 0 },
        {
          elementLength: -1,
          elementTypeFlag: 2,
          text: 'GAS',
          scale: 0.1,
          rotation: 0
        }
      ],
      totalPatternLength: 7
    }

    const line = new AcTrLine(
      [
        { x: 0, y: 0, z: 0 },
        { x: 30, y: 0, z: 0 }
      ],
      traits,
      context
    )

    expect(line.hasComplexLinetypeGlyphs).toBe(true)
    expect(line.hasDrawableGeometry()).toBe(false)
  })

  it('falls back when pattern cycles exceed the density cap', () => {
    const context = new AcTrRenderContext()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineTypeScale = 0.01
    traits.lineType = {
      ...traits.lineType,
      name: 'FENCELINE1',
      pattern: [
        { elementLength: 6.35, elementTypeFlag: 0 },
        {
          elementLength: -2.54,
          elementTypeFlag: 4,
          shapeNumber: 133
        },
        { elementLength: -2.54, elementTypeFlag: 0 },
        { elementLength: 25.4, elementTypeFlag: 0 }
      ],
      totalPatternLength: 36.83
    }

    const points = [
      { x: 0, y: 0, z: 0 },
      { x: 43809, y: 0, z: 0 }
    ]
    expect(
      estimateComplexLineTypeCycles(points, traits.lineType.pattern!, 0.01)
    ).toBeGreaterThan(MAX_COMPLEX_LINETYPE_CYCLES)

    const entity = new AcTrEntity(context)
    expect(
      buildComplexLineTypeGeometry(entity, points, traits, context)
    ).toBe(false)
    expect(entity.children.length).toBe(0)

    const line = new AcTrLine(points, traits, context)
    expect(line.hasComplexLinetypeGlyphs).toBe(false)
    expect(line.children.length).toBeGreaterThan(0)
    // Density fallback: GPU dash mesh, no SHAPE glyph shells.
    expect(line.children[0]).toBeInstanceOf(THREE.LineSegments)
  })

  it('keeps every TEXT placement on long pipes (no subsample)', () => {
    const context = new AcTrRenderContext()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.lineType = {
      ...traits.lineType,
      name: '8IN_PVC',
      pattern: [
        { elementLength: 1, elementTypeFlag: 0 },
        {
          elementLength: -0.5,
          elementTypeFlag: 2,
          text: '8"',
          scale: 0.1,
          rotation: 0
        },
        { elementLength: -0.5, elementTypeFlag: 0 }
      ],
      totalPatternLength: 2
    }

    const points = [
      { x: 0, y: 0, z: 0 },
      { x: 200, y: 0, z: 0 }
    ]
    const cycles = estimateComplexLineTypeCycles(
      points,
      traits.lineType.pattern!,
      1
    )
    expect(cycles).toBeLessThanOrEqual(MAX_COMPLEX_LINETYPE_CYCLES)
    expect(Math.ceil(cycles)).toBeGreaterThan(48)

    const entity = new AcTrEntity(context)
    expect(
      buildComplexLineTypeGeometry(entity, points, traits, context)
    ).toBe(true)
    let glyphCount = 0
    entity.traverse(child => {
      if (child instanceof AcTrGlyphEntity) {
        glyphCount++
      }
    })
    expect(glyphCount).toBeGreaterThan(48)
    expect(Math.abs(glyphCount - Math.round(cycles))).toBeLessThanOrEqual(2)

    const line = new AcTrLine(points, traits, context)
    expect(line.hasComplexLinetypeGlyphs).toBe(true)
  })
})

const GLYPH = 'glyph'
const glyphMaterial = new THREE.MeshBasicMaterial()

type GlyphData = { position: THREE.Vector3Like; rotation?: number }

/** Stands in for mtext-renderer: one mesh at the placement given in the data. */
function renderGlyph(data: GlyphData) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0, 2, 0, 0, 2, 1, 0], 3)
  )
  const mesh = new THREE.Mesh(geometry, glyphMaterial)
  mesh.name = GLYPH
  mesh.position.copy(data.position)
  mesh.rotation.z = data.rotation ?? 0
  const root = new THREE.Group()
  root.add(mesh)
  return Object.assign(root, {
    box: new THREE.Box3(),
    createLayoutData: () => ({ lines: [], chars: [] })
  })
}

function stubTextRenderer() {
  const renderer = AcTrMTextRenderer.getInstance()
  const mtext = jest.fn(renderGlyph)
  const shape = jest.fn(renderGlyph)
  jest.spyOn(renderer, 'syncRenderMText').mockImplementation(mtext as never)
  jest.spyOn(renderer, 'syncRenderShape').mockImplementation(shape as never)
  jest
    .spyOn(renderer, 'asyncRenderMText')
    .mockImplementation((async (...args: [GlyphData]) =>
      mtext(...args)) as never)
  jest
    .spyOn(renderer, 'asyncRenderShape')
    .mockImplementation((async (...args: [GlyphData]) =>
      shape(...args)) as never)
  return { mtext, shape }
}

/** Text styles `upright` and `slanted`, which differ only in the oblique angle. */
function createStyleContext() {
  const context = new AcTrRenderContext()
  const style = { font: 'ltypeshp.shx', widthFactor: 1 }
  const styles: Record<string, object> = {
    upright: { ...style, name: 'upright', obliqueAngle: 0 },
    slanted: { ...style, name: 'slanted', obliqueAngle: 30 }
  }
  context.database = {
    tables: {
      layerTable: { getAt: () => undefined },
      textStyleTable: {
        getAt: (name: string) => ({ textStyle: styles[name] }),
        shapeFiles: []
      }
    }
  } as never
  jest
    .spyOn(FontManager.instance, 'getShapeByCode')
    .mockReturnValue({} as never)
  return context
}

/** A sloped line with three pattern cycles, away from the origin. */
function createShapeLine(...symbols: object[]) {
  return createShapeLineIn(new AcTrRenderContext(), ...symbols)
}

function createShapeLineIn(context: AcTrRenderContext, ...symbols: object[]) {
  const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
  traits.lineType = {
    ...traits.lineType,
    name: 'BATTING',
    pattern: [
      { elementLength: 1, elementTypeFlag: 0 },
      ...symbols.map(symbol => ({
        elementLength: -2,
        elementTypeFlag: 4,
        shapeNumber: 134,
        scale: 1,
        ...symbol
      }))
    ]
  }
  const length = 3 * (1 + 2 * symbols.length)
  return new AcTrLine(
    [
      { x: 100, y: 50, z: 5 },
      { x: 100 + length * 0.6, y: 50 + length * 0.8, z: 5 }
    ],
    traits,
    context
  )
}

function findGlyphMeshes(line: AcTrLine) {
  const meshes: THREE.Mesh[] = []
  line.updateMatrixWorld(true)
  line.traverse(child => {
    if (child.name === GLYPH) {
      meshes.push(child as THREE.Mesh)
    }
  })
  return meshes
}

function worldVertices(line: AcTrLine) {
  return findGlyphMeshes(line).flatMap(mesh => {
    const position = mesh.geometry.getAttribute('position')
    return Array.from({ length: position.count }, (_, i) =>
      new THREE.Vector3()
        .fromBufferAttribute(position, i)
        .applyMatrix4(mesh.matrixWorld)
        .toArray()
    ).flat()
  })
}

function expectCloseTo(actual: number[], expected: number[]) {
  expect(actual).toHaveLength(expected.length)
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 6))
}

/** Draws every glyph on its own, without sharing. */
function drawSeparately(line: AcTrLine) {
  for (const child of [...line.children]) {
    if (child instanceof AcTrGlyphEntity) {
      child.syncDraw()
    }
  }
  return worldVertices(line)
}

describe.each(['syncDraw', 'asyncDraw'] as const)(
  'complex linetype SHAPE symbols in %s',
  method => {
    // The two symbols of BATTING differ only in their rotation and offset.
    const batting = [
      { rotation: 0, offsetX: -0.5 },
      { rotation: 1, offsetX: 0.5, offsetY: 0.25 }
    ]

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('renders equal symbols once and keeps each in its place', async () => {
      const { shape } = stubTextRenderer()
      const expected = drawSeparately(createShapeLine(...batting))
      expect(shape).toHaveBeenCalledTimes(6)
      shape.mockClear()

      const line = createShapeLine(...batting)
      await line[method]()

      expect(shape).toHaveBeenCalledTimes(1)
      expectCloseTo(worldVertices(line), expected)
    })

    it('adds no draw call for the symbols of another line', async () => {
      stubTextRenderer()
      const context = new AcTrRenderContext()
      const batches = new AcTrBatchedGroup()
      const counts: number[] = []
      for (const objectId of ['first', 'second']) {
        const line = createShapeLineIn(context, ...batting)
        line.objectId = objectId
        await line[method]()
        batches.addEntity(line)
        counts.push(batches.children.length)
      }

      expect(counts[1]).toBe(counts[0])
    })

    it('does not share a mesh between different symbols', async () => {
      const symbols = [{}, { shapeNumber: 132 }, { scale: 2 }]
      const { shape } = stubTextRenderer()
      const expected = drawSeparately(createShapeLine(...symbols))
      shape.mockClear()

      const line = createShapeLine(...symbols)
      await line[method]()

      expect(shape).toHaveBeenCalledTimes(3)
      expectCloseTo(worldVertices(line), expected)
    })

    it('does not share a mesh between styles with different oblique angles', async () => {
      const { shape } = stubTextRenderer()
      const line = createShapeLineIn(
        createStyleContext(),
        { style: 'upright' },
        { style: 'slanted' }
      )
      await line[method]()

      const styles = (shape.mock.calls as unknown[][]).map(call => call[1])
      expect(styles).toEqual([
        expect.objectContaining({ obliqueAngle: 0 }),
        expect.objectContaining({ obliqueAngle: 30 })
      ])
    })

    it('renders TEXT and SHAPE symbols of one linetype once each', async () => {
      const symbols = [{}, { elementTypeFlag: 2, text: 'GAS' }]
      const { mtext, shape } = stubTextRenderer()
      const expected = drawSeparately(createShapeLine(...symbols))
      mtext.mockClear()
      shape.mockClear()

      const line = createShapeLine(...symbols)
      await line[method]()

      expect(mtext).toHaveBeenCalledTimes(1)
      expect(shape).toHaveBeenCalledTimes(1)
      expectCloseTo(worldVertices(line), expected)
    })

    it('keeps symbols in place when the first draw has failed', async () => {
      const { shape } = stubTextRenderer()
      const expected = drawSeparately(createShapeLine(...batting))

      const line = createShapeLine(...batting)
      shape.mockImplementation(() => {
        throw new Error('no font')
      })
      await line[method]()
      expect(line.hasDrawableGeometry()).toBe(false)

      shape.mockImplementation(renderGlyph)
      await line[method]()
      expectCloseTo(worldVertices(line), expected)
    })
  }
)
