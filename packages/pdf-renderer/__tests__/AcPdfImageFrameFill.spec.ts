import {
  AcCmTransparency,
  AcDbDatabase,
  AcDbRasterImage,
  AcDbRasterImageDef,
  acdbHostApplicationServices,
  AcGeArea2d,
  AcGePoint2d,
  AcGePoint3d,
  AcGePolyline2d
} from '@mlightcad/data-model'

import type { AcPdfEntity } from '../src/renderer/AcPdfEntity'
import { AcPdfRenderer } from '../src/renderer/AcPdfRenderer'

function rectangleArea(width: number, height: number): AcGeArea2d {
  const area = new AcGeArea2d()
  area.add(
    new AcGePolyline2d(
      [
        new AcGePoint2d(0, 0),
        new AcGePoint2d(width, 0),
        new AcGePoint2d(width, height),
        new AcGePoint2d(0, height)
      ],
      true
    )
  )
  return area
}

describe('PDF missing IMAGE frame fill', () => {
  it('skips fully clear solid fills used for IMAGE hit-testing', () => {
    const renderer = new AcPdfRenderer()
    const traits = renderer.subEntityTraits
    traits.fillType = {
      solidFill: true,
      patternAngle: 0,
      definitionLines: []
    }
    traits.transparency = new AcCmTransparency(0)

    const entity = renderer.area(rectangleArea(10, 5))
    const kinds = new Map<string, number>()
    entity.forEachOp(op => kinds.set(op.kind, (kinds.get(op.kind) ?? 0) + 1))
    expect(kinds.has('fill')).toBe(false)
  })

  it('still paints translucent solid fills', () => {
    const renderer = new AcPdfRenderer()
    const traits = renderer.subEntityTraits
    traits.fillType = {
      solidFill: true,
      patternAngle: 0,
      definitionLines: []
    }
    traits.transparency = new AcCmTransparency(191)

    const entity = renderer.area(rectangleArea(10, 5))
    const kinds = new Map<string, number>()
    entity.forEachOp(op => kinds.set(op.kind, (kinds.get(op.kind) ?? 0) + 1))
    expect(kinds.get('fill')).toBe(1)
    let opacity = 1
    entity.forEachOp(op => {
      if (op.kind === 'fill') opacity = op.style.opacity
    })
    expect(opacity).toBeCloseTo(191 / 255, 5)
  })

  it('draws a missing RasterImage as outline only (no black fill)', () => {
    const db = new AcDbDatabase()
    acdbHostApplicationServices().workingDatabase = db

    const imageDef = new AcDbRasterImageDef()
    imageDef.sourceFileName = 'missing-photo.png'
    db.objects.imageDefinition.setAt('missing-photo.png', imageDef)

    const image = new AcDbRasterImage()
    image.position = new AcGePoint3d(0, 0, 0)
    image.width = 12
    image.height = 8
    image.imageDefId = imageDef.objectId
    // No image blob — frame-only path (acdbDrawImageFrame).
    db.tables.blockTable.modelSpace.appendEntity(image)

    const renderer = new AcPdfRenderer()
    renderer.context.database = db
    const drawn = image.worldDraw(renderer) as unknown as AcPdfEntity

    const kinds = new Map<string, number>()
    drawn.forEachOp(op => kinds.set(op.kind, (kinds.get(op.kind) ?? 0) + 1))
    expect(kinds.has('fill')).toBe(false)
    expect((kinds.get('stroke') ?? 0) + (kinds.get('text') ?? 0)).toBeGreaterThan(
      0
    )
  })
})
