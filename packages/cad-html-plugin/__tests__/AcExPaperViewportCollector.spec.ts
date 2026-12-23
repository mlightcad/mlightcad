import { acexHtmlCollectLayoutViewports } from '@mlightcad/cad-html-core'
import {
  AcDbBlockTableRecord,
  AcDbCircle,
  AcDbDatabase,
  AcDbLayerTableRecord,
  AcDbLayout,
  AcDbViewport,
  AcGePoint3d
} from '@mlightcad/data-model'
import {
  actrClearDrawOrderZAllocator,
  actrReserveEntityDrawOrderZ,
  actrSetDrawOrderZAllocator
} from '@mlightcad/three-renderer'

describe('acexHtmlCollectLayoutViewports', () => {
  it('skips model space and the default paper-space viewport', () => {
    const db = new AcDbDatabase()
    const modelSpace = db.tables.blockTable.modelSpace

    const paper = new AcDbBlockTableRecord()
    paper.name = '*Paper_Space'
    db.tables.blockTable.add(paper)

    const defaultVp = new AcDbViewport()
    defaultVp.centerPoint = new AcGePoint3d(6, 4.5, 0)
    defaultVp.viewCenter = new AcGePoint3d(6, 4.5, 0)
    defaultVp.width = 12
    defaultVp.height = 9
    defaultVp.viewHeight = 9
    paper.appendEntity(defaultVp)

    const userVp = new AcDbViewport()
    userVp.centerPoint = new AcGePoint3d(100, 80, 0)
    userVp.width = 200
    userVp.height = 160
    userVp.viewCenter = new AcGePoint3d(0, 0, 0)
    userVp.viewHeight = 800
    userVp.viewTarget = new AcGePoint3d(50, 40, 0)
    userVp.viewTwistAngle = Math.PI / 6
    paper.appendEntity(userVp)

    expect(
      acexHtmlCollectLayoutViewports(db, modelSpace.objectId, true)
    ).toBeUndefined()

    const viewports = acexHtmlCollectLayoutViewports(db, paper.objectId, false)
    expect(viewports).toHaveLength(1)
    expect(viewports![0]!.paper).toEqual({
      minX: 0,
      minY: 0,
      maxX: 200,
      maxY: 160
    })
    expect(viewports![0]!.twist).toBeCloseTo(Math.PI / 6)
    expect(viewports![0]!.model.minX).toBeLessThan(viewports![0]!.model.maxX)
    expect(viewports![0]!.model.minY).toBeLessThan(viewports![0]!.model.maxY)
  })

  it('includes resolved VPLAYER frozen layer names on the snapshot', () => {
    const db = new AcDbDatabase()
    const layer = new AcDbLayerTableRecord({ name: 'VpFrozen' })
    db.tables.layerTable.add(layer)

    const paper = new AcDbBlockTableRecord()
    paper.name = '*Paper_Space'
    db.tables.blockTable.add(paper)

    const userVp = new AcDbViewport()
    userVp.centerPoint = new AcGePoint3d(100, 80, 0)
    userVp.width = 200
    userVp.height = 160
    userVp.viewCenter = new AcGePoint3d(0, 0, 0)
    userVp.viewHeight = 800
    userVp.viewTarget = new AcGePoint3d(50, 40, 0)
    userVp.frozenLayerIds = [layer.objectId]
    paper.appendEntity(userVp)

    const viewports = acexHtmlCollectLayoutViewports(db, paper.objectId, false)
    expect(viewports).toHaveLength(1)
    expect(viewports![0]!.frozenLayers).toEqual(['VpFrozen'])
  })

  it('records VPCLIP polygons and MVIEW Off without using plot flags', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    const paper = new AcDbBlockTableRecord()
    paper.name = '*Paper_Space'
    db.tables.blockTable.add(paper)

    const circle = new AcDbCircle(new AcGePoint3d(100, 80, 0), 40)
    paper.appendEntity(circle)

    const userVp = new AcDbViewport()
    userVp.centerPoint = new AcGePoint3d(100, 80, 0)
    userVp.width = 200
    userVp.height = 160
    userVp.viewCenter = new AcGePoint3d(0, 0, 0)
    userVp.viewHeight = 800
    userVp.clippingBoundaryId = circle.objectId
    userVp.statusBitFlags = 65536 | 131072
    paper.appendEntity(userVp)

    const viewports = acexHtmlCollectLayoutViewports(db, paper.objectId, false)
    expect(viewports).toHaveLength(1)
    expect(viewports![0]!.clipPolygon?.length).toBeGreaterThanOrEqual(8)
    expect(viewports![0]!.off).toBe(true)
  })

  it('keeps an unclipped viewport when PlotViewportBorders is false', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    const paper = new AcDbBlockTableRecord()
    paper.name = '*Paper_Space'
    db.tables.blockTable.add(paper)

    const userVp = new AcDbViewport()
    userVp.centerPoint = new AcGePoint3d(100, 80, 0)
    userVp.width = 200
    userVp.height = 160
    userVp.viewCenter = new AcGePoint3d(0, 0, 0)
    userVp.viewHeight = 800
    paper.appendEntity(userVp)

    const layout = new AcDbLayout()
    layout.layoutName = 'Layout1'
    layout.blockTableRecordId = paper.objectId
    layout.plotViewportBorders = false
    db.objects.layout.setAt(layout.layoutName, layout)

    const viewports = acexHtmlCollectLayoutViewports(db, paper.objectId, false)
    expect(viewports).toHaveLength(1)
    expect(viewports![0]!.clipPolygon).toBeUndefined()
    expect(viewports![0]!.off).toBeUndefined()
  })

  it('skips entity-invisible viewports', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    const paper = new AcDbBlockTableRecord()
    paper.name = '*Paper_Space'
    db.tables.blockTable.add(paper)

    const userVp = new AcDbViewport()
    userVp.centerPoint = new AcGePoint3d(100, 80, 0)
    userVp.width = 200
    userVp.height = 160
    userVp.viewCenter = new AcGePoint3d(0, 0, 0)
    userVp.viewHeight = 800
    userVp.visibility = false
    paper.appendEntity(userVp)

    expect(
      acexHtmlCollectLayoutViewports(db, paper.objectId, false)
    ).toBeUndefined()
  })

  it('records the reserved paper draw-order key on the viewport snapshot', () => {
    const db = new AcDbDatabase()
    const paper = new AcDbBlockTableRecord()
    paper.name = '*Paper_Space'
    db.tables.blockTable.add(paper)

    const userVp = new AcDbViewport()
    userVp.centerPoint = new AcGePoint3d(100, 80, 0)
    userVp.width = 200
    userVp.height = 160
    userVp.viewCenter = new AcGePoint3d(0, 0, 0)
    userVp.viewHeight = 800
    paper.appendEntity(userVp)

    let next = 7
    actrSetDrawOrderZAllocator(() => next++)
    try {
      actrReserveEntityDrawOrderZ(userVp.objectId)
      const viewports = acexHtmlCollectLayoutViewports(
        db,
        paper.objectId,
        false
      )
      expect(viewports).toHaveLength(1)
      expect(viewports![0]!.drawOrderKey).toBe(7)
    } finally {
      actrClearDrawOrderZAllocator()
    }
  })
})
