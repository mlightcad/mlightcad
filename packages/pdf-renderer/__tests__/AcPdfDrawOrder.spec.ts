import { AcGeBox2d, AcGeMatrix3d } from '@mlightcad/data-model'

import { AcPdfDocumentWriter } from '../src/pdf/AcPdfDocumentWriter'
import { AcPdfEntity } from '../src/renderer/AcPdfEntity'
import { AcPdfGroup } from '../src/renderer/AcPdfGroup'
import { AcPdfViewportContent } from '../src/viewport/AcPdfViewportContent'

function stroked(label: string, drawOrder: number): AcPdfEntity {
  const entity = new AcPdfEntity()
  entity.drawOrder = drawOrder
  entity.box.min.set(0, 0)
  entity.box.max.set(1, 1)
  entity.addOp({
    kind: 'stroke',
    points: [0, 0, 1, 1],
    style: { rgb: { r: 0, g: 0, b: 0 }, opacity: 1, lineWidth: 0 }
  })
  entity.userData = { label }
  return entity
}

function paintOrder(root: AcPdfEntity): string[] {
  const order: string[] = []
  const visit = (entity: AcPdfEntity) => {
    const label = (entity.userData as { label?: string }).label
    if (label) order.push(label)
    for (let i = 0; i < entity.childCount; i++) {
      const child = entity.childAt(i)
      if (child) visit(child)
    }
  }
  const original = AcPdfEntity.prototype.paint
  AcPdfEntity.prototype.paint = function (this: AcPdfEntity, writerOrCtx) {
    const label = (this.userData as { label?: string }).label
    if (label) order.push(label)
    return original.call(this, writerOrCtx)
  }
  try {
    root.paint({
      drawOp() {},
      drawOps() {},
      save() {},
      restore() {},
      clipRect() {},
      clipPolygon() {},
      beginOcg() {},
      beginEntity() {},
      beginActualText() {},
      endMarked() {}
    } as never)
  } finally {
    AcPdfEntity.prototype.paint = original
  }
  void visit
  return order
}

describe('PDF draw order', () => {
  it('keeps an INSERT on the ordinary entity tier when it contains a hatch', () => {
    const hatch = stroked('hatch', -1)
    const line = stroked('line', 0)
    const group = new AcPdfGroup([hatch, line])
    expect(group.drawOrder).toBe(0)
  })

  it('paints hatch children of a block before later linework', () => {
    const line = stroked('line', 0)
    const hatch = stroked('hatch', -1)
    const group = new AcPdfGroup([line, hatch])
    expect(paintOrder(group)).toEqual(['hatch', 'line'])
  })

  it('paints viewport model roots in the same draw-order as the model page', async () => {
    const line = stroked('line', 0)
    const hatch = stroked('hatch', -1)
    const paperBox = new AcGeBox2d()
    paperBox.min.set(0, 0)
    paperBox.max.set(10, 10)
    const viewport = new AcPdfViewportContent(
      [line, hatch],
      new AcGeMatrix3d(),
      paperBox
    )
    expect(paintOrder(viewport)).toEqual(['hatch', 'line'])

    const bytes = await AcPdfDocumentWriter.write([line, hatch], {
      insunits: 4,
      background: 'none'
    })
    expect(bytes.byteLength).toBeGreaterThan(0)
  })
})
