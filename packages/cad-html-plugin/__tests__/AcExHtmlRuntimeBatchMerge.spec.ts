import type {
  AcExHtmlLineBatch,
  AcExHtmlMeshBatch
} from '@mlightcad/cad-html-core'

import {
  acexHtmlMergeLineBatches,
  acexHtmlMergeMeshBatches
} from '../src/AcExHtmlRuntimeBatchMerge.js'

function lineBatch(
  offset: [number, number, number],
  positions: number[],
  overrides: Partial<AcExHtmlLineBatch> = {}
): AcExHtmlLineBatch {
  return {
    layer: '0',
    color: 0xffffff,
    offset,
    positions: Float32Array.from(positions),
    ...overrides
  }
}

describe('acexHtmlMergeLineBatches', () => {
  it('merges adjacent matching styles and rebases geometry and attributes', () => {
    const batches = [
      lineBatch([100, 200, 0], [0, 0, 0, 1, 0, 0], {
        indices: Uint32Array.from([0, 1]),
        lineDistances: Float32Array.from([0, 1]),
        drawOrderKeys: Float32Array.from([2, 2]),
        entitySlots: [
          {
            objectId: 'a',
            vertexStart: 0,
            vertexCount: 2,
            indexStart: 0,
            indexCount: 2
          }
        ]
      }),
      lineBatch([110, 220, 0], [0, 0, 0, 0, 1, 0], {
        indices: Uint32Array.from([0, 1]),
        lineDistances: Float32Array.from([0, 1]),
        drawOrderKeys: Float32Array.from([3, 3]),
        entitySlots: [
          {
            objectId: 'b',
            vertexStart: 0,
            vertexCount: 2,
            indexStart: 0,
            indexCount: 2
          }
        ]
      })
    ]

    const [merged] = acexHtmlMergeLineBatches(batches)

    expect(merged).toBeDefined()
    expect(merged!.offset).toEqual([105, 210.5, 0])
    expect(Array.from(merged!.positions)).toEqual([
      -5, -10.5, 0, -4, -10.5, 0, 5, 9.5, 0, 5, 10.5, 0
    ])
    expect(Array.from(merged!.indices!)).toEqual([0, 1, 2, 3])
    expect(Array.from(merged!.lineDistances!)).toEqual([0, 1, 0, 1])
    expect(Array.from(merged!.drawOrderKeys!)).toEqual([2, 2, 3, 3])
    expect(merged!.entitySlots).toEqual([
      {
        objectId: 'a',
        vertexStart: 0,
        vertexCount: 2,
        indexStart: 0,
        indexCount: 2
      },
      {
        objectId: 'b',
        vertexStart: 2,
        vertexCount: 2,
        indexStart: 2,
        indexCount: 2
      }
    ])
  })

  it('does not merge across a style boundary or a large world extent', () => {
    const red = lineBatch([0, 0, 0], [0, 0, 0, 1, 0, 0])
    const blue = lineBatch([0, 0, 0], [1, 0, 0, 2, 0, 0], {
      color: 0x0000ff
    })
    const afterBlue = lineBatch([0, 0, 0], [2, 0, 0, 3, 0, 0])

    expect(acexHtmlMergeLineBatches([red, blue, afterBlue])).toEqual([
      red,
      blue,
      afterBlue
    ])

    const farApart = lineBatch([1_000_000, 0, 0], [0, 0, 0, 1, 0, 0])
    const result = acexHtmlMergeLineBatches([red, farApart])
    expect(result).toHaveLength(2)
    expect(result[0]).toBe(red)
    expect(result[1]).toBe(farApart)
  })

  it('groups styles globally only when draw-order keys make it safe', () => {
    const firstRed = lineBatch([0, 0, 0], [0, 0, 0, 1, 0, 0], {
      drawOrderKeys: Float32Array.from([1, 1])
    })
    const blue = lineBatch([0, 0, 0], [2, 0, 0, 3, 0, 0], {
      color: 0x0000ff,
      drawOrderKeys: Float32Array.from([2, 2])
    })
    const secondRed = lineBatch([0, 0, 0], [4, 0, 0, 5, 0, 0], {
      drawOrderKeys: Float32Array.from([3, 3])
    })

    const safelyGrouped = acexHtmlMergeLineBatches([firstRed, blue, secondRed])
    expect(safelyGrouped).toHaveLength(2)
    expect(Array.from(safelyGrouped[0]!.drawOrderKeys!)).toEqual([1, 1, 3, 3])

    const sameOrderDifferentStyle = lineBatch([0, 0, 0], [2, 0, 0, 3, 0, 0], {
      color: 0x0000ff,
      drawOrderKeys: Float32Array.from([1, 1])
    })
    expect(
      acexHtmlMergeLineBatches([firstRed, sameOrderDifferentStyle, secondRed])
    ).toHaveLength(3)
  })

  it('merges matching indexed mesh batches and remaps vertex attributes', () => {
    const first: AcExHtmlMeshBatch = {
      layer: '3D',
      color: 0xff0000,
      offset: [0, 0, 0],
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: Uint32Array.from([0, 1, 2]),
      normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      drawOrderKeys: Float32Array.from([1, 1, 1]),
      entitySlots: [
        {
          objectId: 'face-a',
          vertexStart: 0,
          vertexCount: 3,
          indexStart: 0,
          indexCount: 3
        }
      ]
    }
    const second: AcExHtmlMeshBatch = {
      ...first,
      offset: [10, 0, 0],
      positions: Float32Array.from([0, 0, 0, 0, 1, 0, -1, 0, 0]),
      indices: Uint32Array.from([0, 1, 2]),
      drawOrderKeys: Float32Array.from([2, 2, 2]),
      entitySlots: [
        {
          objectId: 'face-b',
          vertexStart: 0,
          vertexCount: 3,
          indexStart: 0,
          indexCount: 3
        }
      ]
    }

    const [merged] = acexHtmlMergeMeshBatches([first, second])

    expect(merged).toBeDefined()
    expect(merged!.offset).toEqual([5, 0.5, 0])
    expect(Array.from(merged!.indices!)).toEqual([0, 1, 2, 3, 4, 5])
    expect(Array.from(merged!.normals!)).toEqual([
      0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1
    ])
    expect(Array.from(merged!.drawOrderKeys!)).toEqual([1, 1, 1, 2, 2, 2])
    expect(merged!.entitySlots).toEqual([
      {
        objectId: 'face-a',
        vertexStart: 0,
        vertexCount: 3,
        indexStart: 0,
        indexCount: 3
      },
      {
        objectId: 'face-b',
        vertexStart: 3,
        vertexCount: 3,
        indexStart: 3,
        indexCount: 3
      }
    ])
  })

  it('keeps patterned hatch meshes separate when rebasing would move the pattern', () => {
    const makeHatch = (
      offset: [number, number, number]
    ): AcExHtmlMeshBatch => ({
      layer: 'Hatch',
      color: 0xffffff,
      offset,
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: Uint32Array.from([0, 1, 2]),
      drawOrderKeys: Float32Array.from([1, 1, 1]),
      hatchPattern: {
        patternAngle: 0,
        patternLines: [
          {
            angle: 0,
            base: [0, 0],
            offset: [1, 1],
            dashLengths: [],
            patternLength: 0
          }
        ]
      }
    })
    const first = makeHatch([0, 0, 0])
    const second = makeHatch([10, 0, 0])

    expect(acexHtmlMergeMeshBatches([first, second])).toEqual([first, second])
  })

  it('does not merge translucent fills whose regrouping would change blending', () => {
    const makeFill = (
      key: number,
      color: number,
      opacity?: number
    ): AcExHtmlMeshBatch => ({
      layer: '0',
      color,
      offset: [0, 0, 0],
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: Uint32Array.from([0, 1, 2]),
      drawOrderKeys: Float32Array.from([key, key, key]),
      ...(opacity != null ? { opacity } : {})
    })
    const first = makeFill(1, 0xff0000, 0.5)
    const middle = makeFill(2, 0x0000ff)
    const second = makeFill(3, 0xff0000, 0.5)

    expect(acexHtmlMergeMeshBatches([first, middle, second])).toEqual([
      first,
      middle,
      second
    ])
  })
})
