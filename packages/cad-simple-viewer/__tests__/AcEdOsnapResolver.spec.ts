import {
  AcDbAlignedDimension,
  AcDbArc,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbCircle,
  AcDbDatabase,
  AcDbEllipse,
  acdbHostApplicationServices,
  AcDbLine,
  AcDbOsnapMode,
  acdbOsnapModesToMask,
  AcDbPolyline,
  AcGeCircArc2d,
  AcGePoint2d,
  AcGePoint3d,
  AcGeVector3d
} from '@mlightcad/data-model'

import { AcApSettingManager } from '../src/app/AcApSettingManager'
import { AcEdOsnapResolver } from '../src/editor/input/AcEdOsnapResolver'
import { AcEdBaseView } from '../src/editor/view/AcEdBaseView'

function installLocalStorageMock() {
  const store = new Map<string, string>()
  const localStorageMock = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value))
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    }
  }
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageMock,
    configurable: true
  })
}

function withWorkingDatabase(run: (db: AcDbDatabase) => void) {
  const db = new AcDbDatabase()
  db.createDefaultData()
  const services = acdbHostApplicationServices() as unknown as {
    _workingDatabase: AcDbDatabase | null
    workingDatabase: AcDbDatabase
  }
  const previous = services._workingDatabase
  services.workingDatabase = db
  try {
    run(db)
  } finally {
    services._workingDatabase = previous
  }
}

function createMockView(
  pickResults: Array<{
    id: string
    minX?: number
    minY?: number
    maxX?: number
    maxY?: number
    viewportId?: string
    children?: Array<{
      id: string
      minX?: number
      minY?: number
      maxX?: number
      maxY?: number
    }>
  }>,
  viewportMappers?: Record<
    string,
    {
      paperToModel: (point: { x: number; y: number }) => {
        x: number
        y: number
      }
      modelToPaper: (point: { x: number; y: number }) => {
        x: number
        y: number
      }
      containsPaperPoint?: (point: { x: number; y: number }) => boolean
    }
  >
): AcEdBaseView {
  return {
    pick: jest.fn().mockReturnValue(pickResults),
    // 1 CSS px == 1 WCS unit so threshold equals hitRadiusPx
    screenToWorld: jest.fn(({ x, y }: { x: number; y: number }) => ({
      x,
      y,
      z: 0
    })),
    getViewportCoordinateMapper: jest.fn((viewportId: string) => {
      const mapper = viewportMappers?.[viewportId]
      if (!mapper) return undefined
      return {
        paperToModel: mapper.paperToModel,
        modelToPaper: mapper.modelToPaper,
        containsPaperPoint: mapper.containsPaperPoint ?? (() => true)
      }
    })
  } as unknown as AcEdBaseView
}

describe('AcEdOsnapResolver', () => {
  beforeEach(() => {
    installLocalStorageMock()
  })

  it('snaps to intersection of two crossing lines', () => {
    withWorkingDatabase(db => {
      const a = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 10, 0)
      )
      const b = new AcDbLine(
        new AcGePoint3d(0, 10, 0),
        new AcGePoint3d(10, 0, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(a)
      db.tables.blockTable.modelSpace.appendEntity(b)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Intersection,
        AcDbOsnapMode.EndPoint
      ])

      const view = createMockView([{ id: a.objectId }, { id: b.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 5.1, y: 4.9 },
        hitRadiusPx: 20
      })

      expect(snap).toEqual({
        x: 5,
        y: 5,
        z: 0,
        type: AcDbOsnapMode.Intersection
      })
      expect(AcEdOsnapResolver.osnapModeToMarkerType(snap!.type)).toBe(
        'intersection'
      )
    })
  })

  it('does not report intersection when only nearest is enabled', () => {
    withWorkingDatabase(db => {
      const a = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 10, 0)
      )
      const b = new AcDbLine(
        new AcGePoint3d(0, 10, 0),
        new AcGePoint3d(10, 0, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(a)
      db.tables.blockTable.modelSpace.appendEntity(b)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Nearest
      ])

      const view = createMockView([{ id: a.objectId }, { id: b.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 5.1, y: 4.9 },
        hitRadiusPx: 20
      })

      expect(snap?.type).not.toBe(AcDbOsnapMode.Intersection)
      expect(snap?.type).toBe(AcDbOsnapMode.Nearest)
    })
  })

  it('skips intersectWith for entity pairs whose extents do not overlap', () => {
    withWorkingDatabase(db => {
      const left = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0)
      )
      const right = new AcDbLine(
        new AcGePoint3d(100, 0, 0),
        new AcGePoint3d(110, 0, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(left)
      db.tables.blockTable.modelSpace.appendEntity(right)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Intersection,
        AcDbOsnapMode.EndPoint
      ])

      const intersectSpy = jest.spyOn(left, 'intersectWith')
      const view = createMockView([
        { id: left.objectId },
        { id: right.objectId }
      ])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: 5, y: 0 },
        hitRadiusPx: 20
      })

      expect(intersectSpy).not.toHaveBeenCalled()
      intersectSpy.mockRestore()
    })
  })

  it('snaps to intersection using only hit INSERT children, not the whole block', () => {
    withWorkingDatabase(db => {
      const block = new AcDbBlockTableRecord()
      block.name = 'INT_BLK'
      db.tables.blockTable.add(block)

      // Dense block contents that must not all participate in INT.
      for (let i = 0; i < 40; i++) {
        block.appendEntity(
          new AcDbLine(new AcGePoint3d(i, -50, 0), new AcGePoint3d(i, 50, 0))
        )
      }
      const diagonal = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 10, 0)
      )
      block.appendEntity(diagonal)

      const insert = new AcDbBlockReference('INT_BLK')
      insert.position = new AcGePoint3d(0, 0, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      const crossing = new AcDbLine(
        new AcGePoint3d(0, 10, 0),
        new AcGePoint3d(10, 0, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(crossing)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Intersection
      ])

      const blockCurvesSpy = jest.spyOn(insert, 'subGetIntersectCurves')
      const view = createMockView([
        {
          id: insert.objectId,
          minX: 0,
          minY: 0,
          maxX: 10,
          maxY: 10,
          children: [
            {
              id: diagonal.objectId,
              minX: 0,
              minY: 0,
              maxX: 10,
              maxY: 10
            }
          ]
        },
        {
          id: crossing.objectId,
          minX: 0,
          minY: 0,
          maxX: 10,
          maxY: 10
        }
      ])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 5.1, y: 4.9 },
        hitRadiusPx: 20
      })

      expect(blockCurvesSpy).not.toHaveBeenCalled()
      expect(snap).toEqual({
        x: 5,
        y: 5,
        z: 0,
        type: AcDbOsnapMode.Intersection
      })
      blockCurvesSpy.mockRestore()
    })
  })

  it('snaps block-line × model polyline INT regardless of pick order', () => {
    withWorkingDatabase(db => {
      const block = new AcDbBlockTableRecord()
      block.name = 'XFRAME_BLK'
      db.tables.blockTable.add(block)

      const diagonal = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 10, 0)
      )
      block.appendEntity(diagonal)

      const insert = new AcDbBlockReference('XFRAME_BLK')
      insert.position = new AcGePoint3d(0, 0, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      const crossing = new AcDbPolyline()
      crossing.addVertexAt(0, new AcGePoint2d(0, 10))
      crossing.addVertexAt(1, new AcGePoint2d(10, 0))
      db.tables.blockTable.modelSpace.appendEntity(crossing)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Intersection
      ])

      const expectInt = (
        pickResults: Array<{
          id: string
          minX?: number
          minY?: number
          maxX?: number
          maxY?: number
          children?: Array<{
            id: string
            minX?: number
            minY?: number
            maxX?: number
            maxY?: number
          }>
        }>
      ) => {
        const resolver = new AcEdOsnapResolver(createMockView(pickResults))
        expect(
          resolver.resolve({
            cursorWcs: { x: 5.1, y: 4.9 },
            hitRadiusPx: 20
          })
        ).toEqual({
          x: 5,
          y: 5,
          z: 0,
          type: AcDbOsnapMode.Intersection
        })
      }

      const insertHit = {
        id: insert.objectId,
        minX: 0,
        minY: 0,
        maxX: 10,
        maxY: 10,
        children: [
          {
            id: diagonal.objectId,
            minX: 0,
            minY: 0,
            maxX: 10,
            maxY: 10
          }
        ]
      }
      const polyHit = {
        id: crossing.objectId,
        minX: 0,
        minY: 0,
        maxX: 10,
        maxY: 10
      }

      // Polyline listed first forces A=polyline, B=block-line (needs A→B fallback).
      expectInt([polyHit, insertHit])
      expectInt([insertHit, polyHit])
    })
  })

  it('snaps to intersection of a block line and a dimension using *D leaf child ids', () => {
    withWorkingDatabase(db => {
      const block = new AcDbBlockTableRecord()
      block.name = 'DIM_INT_BLK'
      db.tables.blockTable.add(block)

      const axis = new AcDbLine(
        new AcGePoint3d(5, 0, 0),
        new AcGePoint3d(5, 10, 0)
      )
      block.appendEntity(axis)

      const dim = new AcDbAlignedDimension(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0),
        new AcGePoint3d(5, 5, 0)
      )
      block.appendEntity(dim)
      dim.recomputeDimBlock()

      const dimBlock = db.tables.blockTable.getAt(dim.dimBlockId!)
      const dimLeaf = [...dimBlock!.newIterator()].find(
        entity => entity.dxfTypeName === 'LINE'
      )
      expect(dimLeaf).toBeDefined()

      const insert = new AcDbBlockReference('DIM_INT_BLK')
      insert.position = new AcGePoint3d(100, 20, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Intersection
      ])

      const view = createMockView([
        {
          id: insert.objectId,
          minX: 100,
          minY: 20,
          maxX: 110,
          maxY: 30,
          children: [
            {
              id: axis.objectId,
              minX: 105,
              minY: 20,
              maxX: 105,
              maxY: 30
            },
            {
              // Spatial index stores anonymous *D leaf ids, not the DIMENSION.
              id: dimLeaf!.objectId,
              minX: 100,
              minY: 25,
              maxX: 110,
              maxY: 25
            }
          ]
        }
      ])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 105.1, y: 25.1 },
        hitRadiusPx: 20
      })

      expect(snap).toEqual({
        x: 105,
        y: 25,
        z: 0,
        type: AcDbOsnapMode.Intersection
      })
    })
  })

  it('snaps to intersection of a nested-block line and dimension *D leaf', () => {
    withWorkingDatabase(db => {
      const inner = new AcDbBlockTableRecord()
      inner.name = 'DIM_INT_INNER'
      db.tables.blockTable.add(inner)

      const axis = new AcDbLine(
        new AcGePoint3d(5, 0, 0),
        new AcGePoint3d(5, 10, 0)
      )
      inner.appendEntity(axis)
      const dim = new AcDbAlignedDimension(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0),
        new AcGePoint3d(5, 5, 0)
      )
      inner.appendEntity(dim)
      dim.recomputeDimBlock()
      const dimBlock = db.tables.blockTable.getAt(dim.dimBlockId!)
      const dimLeaf = [...dimBlock!.newIterator()].find(
        entity => entity.dxfTypeName === 'LINE'
      )
      expect(dimLeaf).toBeDefined()

      const outer = new AcDbBlockTableRecord()
      outer.name = 'DIM_INT_OUTER'
      db.tables.blockTable.add(outer)
      const nested = new AcDbBlockReference('DIM_INT_INNER')
      nested.position = new AcGePoint3d(3, 4, 0)
      outer.appendEntity(nested)

      const insert = new AcDbBlockReference('DIM_INT_OUTER')
      insert.position = new AcGePoint3d(100, 20, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Intersection
      ])

      const view = createMockView([
        {
          id: insert.objectId,
          minX: 108,
          minY: 24,
          maxX: 118,
          maxY: 34,
          children: [
            {
              id: axis.objectId,
              minX: 108,
              minY: 24,
              maxX: 108,
              maxY: 34
            },
            {
              id: dimLeaf!.objectId,
              minX: 103,
              minY: 29,
              maxX: 113,
              maxY: 29
            }
          ]
        }
      ])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 108.1, y: 29.1 },
        hitRadiusPx: 20
      })

      expect(snap).toEqual({
        x: 108,
        y: 29,
        z: 0,
        type: AcDbOsnapMode.Intersection
      })
    })
  })

  it('snaps a model-space line to a dimension inside a translated INSERT', () => {
    withWorkingDatabase(db => {
      const block = new AcDbBlockTableRecord()
      block.name = 'DIM_XFRAME_BLK'
      db.tables.blockTable.add(block)
      const dim = new AcDbAlignedDimension(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0),
        new AcGePoint3d(5, 5, 0)
      )
      block.appendEntity(dim)
      dim.recomputeDimBlock()
      const dimBlock = db.tables.blockTable.getAt(dim.dimBlockId!)
      const dimLeaf = [...dimBlock!.newIterator()].find(
        entity => entity.dxfTypeName === 'LINE'
      )
      expect(dimLeaf).toBeDefined()

      const insert = new AcDbBlockReference('DIM_XFRAME_BLK')
      insert.position = new AcGePoint3d(100, 20, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      const crossing = new AcDbLine(
        new AcGePoint3d(105, 20, 0),
        new AcGePoint3d(105, 30, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(crossing)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Intersection
      ])

      const insertHit = {
        id: insert.objectId,
        minX: 100,
        minY: 20,
        maxX: 110,
        maxY: 30,
        children: [
          {
            id: dimLeaf!.objectId,
            minX: 100,
            minY: 25,
            maxX: 110,
            maxY: 25
          }
        ]
      }
      const lineHit = {
        id: crossing.objectId,
        minX: 105,
        minY: 20,
        maxX: 105,
        maxY: 30
      }

      const expectInt = (
        pickResults: Array<{
          id: string
          minX?: number
          minY?: number
          maxX?: number
          maxY?: number
          children?: Array<{
            id: string
            minX?: number
            minY?: number
            maxX?: number
            maxY?: number
          }>
        }>
      ) => {
        const resolver = new AcEdOsnapResolver(createMockView(pickResults))
        expect(
          resolver.resolve({
            cursorWcs: { x: 105.1, y: 25.1 },
            hitRadiusPx: 20
          })
        ).toEqual({
          x: 105,
          y: 25,
          z: 0,
          type: AcDbOsnapMode.Intersection
        })
      }

      expectInt([lineHit, insertHit])
      expectInt([insertHit, lineHit])
    })
  })

  it('snaps a model-space polyline to a dimension inside a translated INSERT', () => {
    withWorkingDatabase(db => {
      const block = new AcDbBlockTableRecord()
      block.name = 'DIM_XFRAME_POLY'
      db.tables.blockTable.add(block)
      const dim = new AcDbAlignedDimension(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0),
        new AcGePoint3d(5, 5, 0)
      )
      block.appendEntity(dim)
      dim.recomputeDimBlock()
      const dimBlock = db.tables.blockTable.getAt(dim.dimBlockId!)
      const dimLeaf = [...dimBlock!.newIterator()].find(
        entity => entity.dxfTypeName === 'LINE'
      )
      expect(dimLeaf).toBeDefined()

      const insert = new AcDbBlockReference('DIM_XFRAME_POLY')
      insert.position = new AcGePoint3d(100, 20, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      const crossing = new AcDbPolyline()
      crossing.addVertexAt(0, new AcGePoint2d(105, 20))
      crossing.addVertexAt(1, new AcGePoint2d(105, 30))
      db.tables.blockTable.modelSpace.appendEntity(crossing)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Intersection
      ])

      const insertHit = {
        id: insert.objectId,
        minX: 100,
        minY: 20,
        maxX: 110,
        maxY: 30,
        children: [
          {
            id: dimLeaf!.objectId,
            minX: 100,
            minY: 25,
            maxX: 110,
            maxY: 25
          }
        ]
      }
      const polyHit = {
        id: crossing.objectId,
        minX: 105,
        minY: 20,
        maxX: 105,
        maxY: 30
      }

      const expectInt = (
        pickResults: Array<{
          id: string
          minX?: number
          minY?: number
          maxX?: number
          maxY?: number
          children?: Array<{
            id: string
            minX?: number
            minY?: number
            maxX?: number
            maxY?: number
          }>
        }>
      ) => {
        const resolver = new AcEdOsnapResolver(createMockView(pickResults))
        expect(
          resolver.resolve({
            cursorWcs: { x: 105.1, y: 25.1 },
            hitRadiusPx: 20
          })
        ).toEqual({
          x: 105,
          y: 25,
          z: 0,
          type: AcDbOsnapMode.Intersection
        })
      }

      expectInt([polyHit, insertHit])
      expectInt([insertHit, polyHit])
    })
  })

  it('snaps to a dimension endpoint inside an INSERT from a *D leaf child id', () => {
    withWorkingDatabase(db => {
      const block = new AcDbBlockTableRecord()
      block.name = 'DIM_END_BLK'
      db.tables.blockTable.add(block)
      const dim = new AcDbAlignedDimension(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0),
        new AcGePoint3d(5, 5, 0)
      )
      block.appendEntity(dim)
      dim.recomputeDimBlock()
      const dimBlock = db.tables.blockTable.getAt(dim.dimBlockId!)
      const dimLeaf = [...dimBlock!.newIterator()].find(
        entity => entity.dxfTypeName === 'LINE'
      )
      expect(dimLeaf).toBeDefined()

      const insert = new AcDbBlockReference('DIM_END_BLK')
      insert.position = new AcGePoint3d(100, 20, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.EndPoint
      ])

      const localSnaps: AcGePoint3d[] = []
      dim.subGetOsnapPoints(
        AcDbOsnapMode.EndPoint,
        new AcGePoint3d(0, 5, 0),
        new AcGePoint3d(0, 5, 0),
        localSnaps
      )
      expect(localSnaps.length).toBeGreaterThan(0)
      const world = new AcGePoint3d(localSnaps[0]!).applyMatrix4(
        insert.blockTransform
      )

      const view = createMockView([
        {
          id: insert.objectId,
          minX: 100,
          minY: 20,
          maxX: 110,
          maxY: 30,
          children: [
            {
              id: dimLeaf!.objectId,
              minX: 100,
              minY: 20,
              maxX: 110,
              maxY: 30
            }
          ]
        }
      ])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: world.x + 0.1, y: world.y + 0.1 },
        hitRadiusPx: 20
      })

      expect(snap?.type).toBe(AcDbOsnapMode.EndPoint)
      expect(snap?.x).toBeCloseTo(world.x)
      expect(snap?.y).toBeCloseTo(world.y)
    })
  })

  it('prefers endpoint over coincident intersection at the same location', () => {
    withWorkingDatabase(db => {
      // T-junction: vertical line endpoint lies on horizontal line
      const horizontal = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0)
      )
      const vertical = new AcDbLine(
        new AcGePoint3d(5, 0, 0),
        new AcGePoint3d(5, 10, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(horizontal)
      db.tables.blockTable.modelSpace.appendEntity(vertical)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.EndPoint,
        AcDbOsnapMode.Intersection
      ])

      const view = createMockView([
        { id: horizontal.objectId },
        { id: vertical.objectId }
      ])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 5.05, y: 0.05 },
        hitRadiusPx: 20
      })

      expect(snap?.type).toBe(AcDbOsnapMode.EndPoint)
      expect(snap?.x).toBeCloseTo(5, 5)
      expect(snap?.y).toBeCloseTo(0, 5)
    })
  })

  it('acquires a center tick when hovering a large circle without snapping to the center', () => {
    withWorkingDatabase(db => {
      const circle = new AcDbCircle(new AcGePoint3d(0, 0, 0), 100)
      db.tables.blockTable.modelSpace.appendEntity(circle)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([{ id: circle.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 100, y: 0 },
        hitRadiusPx: 20
      })

      expect(snap).toBeUndefined()
      expect(resolver.acquiredCenterMarks).toHaveLength(1)
      expect(resolver.acquiredCenterMarks[0]?.x).toBeCloseTo(0, 5)
      expect(resolver.acquiredCenterMarks[0]?.y).toBeCloseTo(0, 5)
      expect(
        AcEdOsnapResolver.displayCenterMarks(resolver.acquiredCenterMarks, snap)
      ).toHaveLength(1)
    })
  })

  it('snaps to an acquired circle center after the cursor moves onto the tick', () => {
    withWorkingDatabase(db => {
      const circle = new AcDbCircle(new AcGePoint3d(0, 0, 0), 100)
      db.tables.blockTable.modelSpace.appendEntity(circle)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([{ id: circle.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: 100, y: 0 },
        hitRadiusPx: 20
      })
      ;(view.pick as jest.Mock).mockReturnValue([])
      const snap = resolver.resolve({
        cursorWcs: { x: 1, y: 0 },
        hitRadiusPx: 20
      })

      expect(snap?.type).toBe(AcDbOsnapMode.Center)
      expect(snap?.x).toBeCloseTo(0, 5)
      expect(snap?.y).toBeCloseTo(0, 5)
      expect(
        AcEdOsnapResolver.displayCenterMarks(resolver.acquiredCenterMarks, snap)
      ).toHaveLength(0)
    })
  })

  it('keeps the acquired center tick after the cursor leaves the curve until the command ends', () => {
    withWorkingDatabase(db => {
      const circle = new AcDbCircle(new AcGePoint3d(0, 0, 0), 100)
      db.tables.blockTable.modelSpace.appendEntity(circle)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([{ id: circle.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: 100, y: 0 },
        hitRadiusPx: 20
      })
      ;(view.pick as jest.Mock).mockReturnValue([])
      const snap = resolver.resolve({
        cursorWcs: { x: 200, y: 0 },
        hitRadiusPx: 20
      })

      expect(snap).toBeUndefined()
      expect(resolver.acquiredCenterMarks).toHaveLength(1)

      const nearCenter = resolver.resolve({
        cursorWcs: { x: 1, y: 0 },
        hitRadiusPx: 20
      })
      expect(nearCenter?.type).toBe(AcDbOsnapMode.Center)

      resolver.clearAcquiredCenters()
      expect(resolver.acquiredCenterMarks).toHaveLength(0)
    })
  })

  it('snaps to circle center immediately when the center is already within the aperture', () => {
    withWorkingDatabase(db => {
      const circle = new AcDbCircle(new AcGePoint3d(0, 0, 0), 10)
      db.tables.blockTable.modelSpace.appendEntity(circle)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([{ id: circle.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 10, y: 0 },
        hitRadiusPx: 20
      })

      expect(snap?.type).toBe(AcDbOsnapMode.Center)
      expect(snap?.x).toBeCloseTo(0, 5)
      expect(snap?.y).toBeCloseTo(0, 5)
    })
  })

  it('acquires the arc center when hovering an arc', () => {
    withWorkingDatabase(db => {
      const arc = new AcDbArc(new AcGePoint3d(0, 0, 0), 50, 0, Math.PI / 2)
      db.tables.blockTable.modelSpace.appendEntity(arc)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([{ id: arc.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: 50, y: 0 },
        hitRadiusPx: 20
      })

      expect(resolver.acquiredCenterMarks).toHaveLength(1)
      expect(resolver.acquiredCenterMarks[0]?.x).toBeCloseTo(0, 5)
      expect(resolver.acquiredCenterMarks[0]?.y).toBeCloseTo(0, 5)
    })
  })

  it('acquires the ellipse center when hovering an ellipse', () => {
    withWorkingDatabase(db => {
      const ellipse = new AcDbEllipse(
        new AcGePoint3d(2, 3, 0),
        AcGeVector3d.Z_AXIS,
        AcGeVector3d.X_AXIS,
        40,
        20,
        0,
        Math.PI * 2
      )
      db.tables.blockTable.modelSpace.appendEntity(ellipse)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([{ id: ellipse.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: 42, y: 3 },
        hitRadiusPx: 20
      })

      expect(resolver.acquiredCenterMarks).toHaveLength(1)
      expect(resolver.acquiredCenterMarks[0]?.x).toBeCloseTo(2, 5)
      expect(resolver.acquiredCenterMarks[0]?.y).toBeCloseTo(3, 5)
    })
  })

  it('acquires the bulge-arc center when hovering a polyline arc segment', () => {
    withWorkingDatabase(db => {
      const polyline = new AcDbPolyline()
      polyline.addVertexAt(0, new AcGePoint2d(0, 0), 1)
      polyline.addVertexAt(1, new AcGePoint2d(10, 0))
      db.tables.blockTable.modelSpace.appendEntity(polyline)

      const expected = new AcGeCircArc2d({ x: 0, y: 0 }, { x: 10, y: 0 }, 1)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([{ id: polyline.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: {
          x: expected.midPoint.x,
          y: expected.midPoint.y
        },
        hitRadiusPx: 20
      })

      expect(resolver.acquiredCenterMarks).toHaveLength(1)
      expect(resolver.acquiredCenterMarks[0]?.x).toBeCloseTo(
        expected.center.x,
        5
      )
      expect(resolver.acquiredCenterMarks[0]?.y).toBeCloseTo(
        expected.center.y,
        5
      )
    })
  })

  it('does not acquire a center tick when hovering a line', () => {
    withWorkingDatabase(db => {
      const line = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(line)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center,
        AcDbOsnapMode.EndPoint
      ])

      const view = createMockView([{ id: line.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: 5, y: 0 },
        hitRadiusPx: 20
      })

      expect(resolver.acquiredCenterMarks).toHaveLength(0)
    })
  })

  it('accumulates center ticks from multiple hovered circles in one command', () => {
    withWorkingDatabase(db => {
      const a = new AcDbCircle(new AcGePoint3d(0, 0, 0), 40)
      const b = new AcDbCircle(new AcGePoint3d(100, 0, 0), 40)
      db.tables.blockTable.modelSpace.appendEntity(a)
      db.tables.blockTable.modelSpace.appendEntity(b)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([{ id: a.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: 40, y: 0 },
        hitRadiusPx: 20
      })
      ;(view.pick as jest.Mock).mockReturnValue([{ id: b.objectId }])
      resolver.resolve({
        cursorWcs: { x: 140, y: 0 },
        hitRadiusPx: 20
      })

      expect(resolver.acquiredCenterMarks).toHaveLength(2)
      expect(resolver.acquiredCenterMarks[0]?.x).toBeCloseTo(0, 5)
      expect(resolver.acquiredCenterMarks[1]?.x).toBeCloseTo(100, 5)
    })
  })

  it('acquires the center of a circle inside a block reference', () => {
    withWorkingDatabase(db => {
      const block = new AcDbBlockTableRecord()
      block.name = 'CEN_BLK'
      db.tables.blockTable.add(block)
      const circle = new AcDbCircle(new AcGePoint3d(0, 0, 0), 80)
      block.appendEntity(circle)

      const insert = new AcDbBlockReference('CEN_BLK')
      insert.position = new AcGePoint3d(30, 10, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([
        { id: insert.objectId, children: [{ id: circle.objectId }] }
      ])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 110, y: 10 },
        hitRadiusPx: 20
      })

      expect(snap).toBeUndefined()
      expect(resolver.acquiredCenterMarks).toHaveLength(1)
      expect(resolver.acquiredCenterMarks[0]?.x).toBeCloseTo(30, 5)
      expect(resolver.acquiredCenterMarks[0]?.y).toBeCloseTo(10, 5)
    })
  })

  it('acquires the bulge-arc center of a polyline inside a block reference', () => {
    withWorkingDatabase(db => {
      const block = new AcDbBlockTableRecord()
      block.name = 'PL_BLK'
      db.tables.blockTable.add(block)
      const polyline = new AcDbPolyline()
      polyline.addVertexAt(0, new AcGePoint2d(0, 0), 1)
      polyline.addVertexAt(1, new AcGePoint2d(10, 0))
      block.appendEntity(polyline)

      const insert = new AcDbBlockReference('PL_BLK')
      insert.position = new AcGePoint3d(20, 0, 0)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      const local = new AcGeCircArc2d({ x: 0, y: 0 }, { x: 10, y: 0 }, 1)
      const expected = new AcGePoint3d(
        local.center.x,
        local.center.y,
        0
      ).applyMatrix4(insert.blockTransform)
      const mid = new AcGePoint3d(
        local.midPoint.x,
        local.midPoint.y,
        0
      ).applyMatrix4(insert.blockTransform)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([
        { id: insert.objectId, children: [{ id: polyline.objectId }] }
      ])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: mid.x, y: mid.y },
        hitRadiusPx: 20
      })

      expect(resolver.acquiredCenterMarks).toHaveLength(1)
      expect(resolver.acquiredCenterMarks[0]?.x).toBeCloseTo(expected.x, 5)
      expect(resolver.acquiredCenterMarks[0]?.y).toBeCloseTo(expected.y, 5)
    })
  })

  it('snaps to the hovered nested INSERT instance, not the first DFS match (#745)', () => {
    withWorkingDatabase(db => {
      const cell = new AcDbBlockTableRecord()
      cell.name = 'CELL_OSNAP_745'
      db.tables.blockTable.add(cell)
      const line = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(1, 0, 0)
      )
      cell.appendEntity(line)

      const row = new AcDbBlockTableRecord()
      row.name = 'ROW_OSNAP_745'
      db.tables.blockTable.add(row)
      for (const x of [0, 100]) {
        const nested = new AcDbBlockReference('CELL_OSNAP_745')
        nested.position = new AcGePoint3d(x, 0, 0)
        row.appendEntity(nested)
      }

      const insert = new AcDbBlockReference('ROW_OSNAP_745')
      db.tables.blockTable.modelSpace.appendEntity(insert)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.EndPoint
      ])

      const view = createMockView([
        {
          id: insert.objectId,
          children: [
            {
              id: `${line.objectId}#1`,
              minX: 100,
              minY: -0.1,
              maxX: 101,
              maxY: 0.1
            }
          ]
        }
      ])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 100.9, y: 0 },
        hitRadiusPx: 20
      })

      expect(snap?.type).toBe(AcDbOsnapMode.EndPoint)
      expect(snap?.x).toBeCloseTo(101, 5)
      expect(snap?.y).toBeCloseTo(0, 5)
    })
  })

  it('transforms nested insert centers through the parent block transform', () => {
    withWorkingDatabase(db => {
      const inner = new AcDbBlockTableRecord()
      inner.name = 'INNER_CEN_BLK'
      db.tables.blockTable.add(inner)
      const circle = new AcDbCircle(new AcGePoint3d(0, 0, 0), 50)
      inner.appendEntity(circle)

      const outer = new AcDbBlockTableRecord()
      outer.name = 'OUTER_CEN_BLK'
      db.tables.blockTable.add(outer)
      const nestedInsert = new AcDbBlockReference('INNER_CEN_BLK')
      nestedInsert.position = new AcGePoint3d(10, 0, 0)
      outer.appendEntity(nestedInsert)

      const insert = new AcDbBlockReference('OUTER_CEN_BLK')
      insert.position = new AcGePoint3d(100, 20, 0)
      insert.scaleFactors = new AcGePoint3d(2, 2, 1)
      db.tables.blockTable.modelSpace.appendEntity(insert)

      const expected = new AcGePoint3d(0, 0, 0)
        .applyMatrix4(nestedInsert.blockTransform)
        .applyMatrix4(insert.blockTransform)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.Center
      ])

      const view = createMockView([
        {
          id: insert.objectId,
          children: [{ id: nestedInsert.objectId }]
        }
      ])
      const resolver = new AcEdOsnapResolver(view)
      resolver.resolve({
        cursorWcs: { x: expected.x + 50, y: expected.y },
        hitRadiusPx: 20
      })

      expect(resolver.acquiredCenterMarks).toHaveLength(1)
      expect(resolver.acquiredCenterMarks[0]?.x).toBeCloseTo(expected.x, 5)
      expect(resolver.acquiredCenterMarks[0]?.y).toBeCloseTo(expected.y, 5)
      expect(resolver.acquiredCenterMarks[0]?.x).not.toBeCloseTo(10, 5)
    })
  })

  it('snaps to an entity owned by a non-model-space block table record (#746)', () => {
    withWorkingDatabase(db => {
      // Stand-in for a layout's own paper-space block table record: an
      // entity here is never reachable via `modelSpace.getIdAt` (owner
      // mismatch), which is exactly why the sheet's own frame/title-block
      // entities used to offer no snap at all.
      const sheet = new AcDbBlockTableRecord()
      sheet.name = 'SHEET_BTR_746'
      db.tables.blockTable.add(sheet)
      const line = new AcDbLine(
        new AcGePoint3d(0, 0, 0),
        new AcGePoint3d(10, 0, 0)
      )
      sheet.appendEntity(line)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.EndPoint
      ])

      const view = createMockView([{ id: line.objectId }])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 0.2, y: 0.1 },
        hitRadiusPx: 20
      })

      expect(snap).toEqual({
        x: 0,
        y: 0,
        z: 0,
        type: AcDbOsnapMode.EndPoint
      })
    })
  })

  it('maps a viewport drill-through hit from model space back to paper space (#746)', () => {
    withWorkingDatabase(db => {
      const line = new AcDbLine(
        new AcGePoint3d(100, 100, 0),
        new AcGePoint3d(110, 100, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(line)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.EndPoint
      ])

      // Viewport maps paper (0,0..20,20) onto model (100,100..120,120):
      // a 2x paper-to-model scale, offset by (100,100).
      const viewportId = 'VP_746'
      const paperToModel = (p: { x: number; y: number }) => ({
        x: p.x * 2 + 100,
        y: p.y * 2 + 100
      })
      const modelToPaper = (p: { x: number; y: number }) => ({
        x: (p.x - 100) / 2,
        y: (p.y - 100) / 2
      })

      const view = createMockView([{ id: line.objectId, viewportId }], {
        [viewportId]: { paperToModel, modelToPaper }
      })
      const resolver = new AcEdOsnapResolver(view)

      // Paper-space cursor near the line's first endpoint once mapped
      // through the viewport (model (100,100) -> paper (0,0)).
      const snap = resolver.resolve({
        cursorWcs: { x: 0.3, y: 0.2 },
        hitRadiusPx: 20
      })

      expect(snap).toEqual({
        x: 0,
        y: 0,
        z: 0,
        type: AcDbOsnapMode.EndPoint
      })
    })
  })

  it('skips a viewport drill-through hit when no coordinate mapper is available', () => {
    withWorkingDatabase(db => {
      const line = new AcDbLine(
        new AcGePoint3d(100, 100, 0),
        new AcGePoint3d(110, 100, 0)
      )
      db.tables.blockTable.modelSpace.appendEntity(line)

      AcApSettingManager.instance.osnapModes = acdbOsnapModesToMask([
        AcDbOsnapMode.EndPoint
      ])

      // Tagged as a drill-through hit, but the view has no mapper for that
      // viewport id — must not fall back to treating model WCS as paper.
      const view = createMockView([
        { id: line.objectId, viewportId: 'VP_GONE' }
      ])
      const resolver = new AcEdOsnapResolver(view)
      const snap = resolver.resolve({
        cursorWcs: { x: 100.2, y: 100.1 },
        hitRadiusPx: 20
      })

      expect(snap).toBeUndefined()
    })
  })
})
