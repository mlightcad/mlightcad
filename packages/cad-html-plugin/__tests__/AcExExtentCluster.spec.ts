import {
  acexHtmlSplitDominantCluster,
  acexHtmlUnionDominantCluster
} from '@mlightcad/cad-html-core'

function box(minX: number, minY: number, maxX: number, maxY: number) {
  return { minX, minY, maxX, maxY }
}

/** Boxes of one A0 sheet: frames, plan blocks and a dense title-block strip. */
function a0Sheet(x0: number, y0: number) {
  const boxes = [
    box(x0, y0, x0 + 594500, y0 + 420500),
    box(x0 + 12500, y0 + 5000, x0 + 589500, y0 + 415500),
    box(x0 + 100000, y0 + 12000, x0 + 450000, y0 + 410000),
    box(x0 + 135000, y0 + 70000, x0 + 415000, y0 + 375000),
    box(x0 + 123000, y0 + 67000, x0 + 426000, y0 + 380000)
  ]
  for (let i = 0; i < 400; i++) {
    const x = x0 + 557000 + (i % 20) * 1500
    const y = y0 + 10000 + Math.floor(i / 20) * 20000
    boxes.push(box(x, y, x + 1200, y + 800))
  }
  return boxes
}

describe('AcExExtentCluster', () => {
  it('keeps small samples unchanged', () => {
    const boxes = [box(0, 0, 1, 1), box(2, 0, 3, 1), box(4, 0, 5, 1)]
    expect(acexHtmlUnionDominantCluster(boxes)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 5,
      maxY: 1
    })
  })

  it('peels a far outlier batch from the majority site cluster', () => {
    const site: ReturnType<typeof box>[] = []
    for (let i = 0; i < 10; i++) {
      site.push(box(490000 + i * 100, 3420000, 490050 + i * 100, 3420100))
    }
    const outlier = box(1e75, 1e63, 1e75 + 12, 1e63 + 12)
    const clustered = acexHtmlUnionDominantCluster([...site, outlier])
    expect(clustered).not.toBeNull()
    expect(clustered!.maxX).toBeLessThan(1e10)
    expect(clustered!.minX).toBeGreaterThan(489000)
  })

  it('keeps every sheet of a multi-sheet model space', () => {
    // Two A0 sheets ~100k apart: the second sheet used to be peeled because
    // dense title-block strokes make the typical neighbour gap tiny.
    const clustered = acexHtmlUnionDominantCluster([
      ...a0Sheet(38071413, 5171505),
      ...a0Sheet(38766163, 5171505)
    ])
    expect(clustered).toEqual({
      minX: 38071413,
      minY: 5171505,
      maxX: 38766163 + 594500,
      maxY: 5171505 + 420500
    })
  })

  it('does not peel nearby columns with only a modest gap', () => {
    const boxes = [
      box(0, 0, 10, 10),
      box(20, 0, 30, 10),
      box(40, 0, 50, 10),
      box(60, 0, 70, 10),
      box(80, 0, 90, 10),
      box(100, 0, 110, 10),
      box(120, 0, 130, 10),
      box(140, 0, 150, 10)
    ]
    const afterX = acexHtmlSplitDominantCluster(boxes, 'x')
    expect(afterX).toHaveLength(boxes.length)
  })
})
