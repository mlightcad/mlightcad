import {
  AcDbAlignedDimension,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  AcDbDatabase,
  AcDbEntity,
  acdbHostApplicationServices,
  AcDbLine,
  AcGePoint3d
} from '@mlightcad/data-model'

import {
  ACED_MAX_ACQUIRED_CENTER_MARKS,
  type AcEdOsnapCenterMark,
  canonicalGsMark,
  gsMarkOccurrence,
  mergeAcquiredCenterMarks,
  resolveBlockSubEntity
} from '../src/editor/input/AcEdOsnapCenterMarks'

function mark(x: number, y = 0): AcEdOsnapCenterMark {
  return { x, y, z: 0 }
}

describe('gsMark helpers', () => {
  it('parses canonical id and occurrence from spatial-index suffixes', () => {
    expect(canonicalGsMark('abc')).toBe('abc')
    expect(canonicalGsMark('abc#1')).toBe('abc')
    expect(gsMarkOccurrence('abc')).toBe(0)
    expect(gsMarkOccurrence('abc#1')).toBe(1)
    expect(gsMarkOccurrence('abc#12')).toBe(12)
  })
})

describe('resolveBlockSubEntity', () => {
  it('resolves the Nth duplicate nested INSERT instance (#745)', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()

    const cell = new AcDbBlockTableRecord()
    cell.name = 'CELL_745'
    db.tables.blockTable.add(cell)
    const line = new AcDbLine(
      new AcGePoint3d(0, 0, 0),
      new AcGePoint3d(1, 0, 0)
    )
    cell.appendEntity(line)

    const row = new AcDbBlockTableRecord()
    row.name = 'ROW_745'
    db.tables.blockTable.add(row)
    for (const x of [0, 100]) {
      const nested = new AcDbBlockReference('CELL_745')
      nested.position = new AcGePoint3d(x, 0, 0)
      row.appendEntity(nested)
    }

    const ref = new AcDbBlockReference('ROW_745')
    db.tables.blockTable.modelSpace.appendEntity(ref)

    const first = resolveBlockSubEntity(ref, line.objectId)
    expect(first).toBeDefined()
    const firstOrigin = new AcGePoint3d(0, 0, 0).applyMatrix4(first!.transform)
    expect(firstOrigin.x).toBeCloseTo(0)
    expect(firstOrigin.y).toBeCloseTo(0)

    const second = resolveBlockSubEntity(ref, `${line.objectId}#1`)
    expect(second).toBeDefined()
    const secondOrigin = new AcGePoint3d(0, 0, 0).applyMatrix4(
      second!.transform
    )
    expect(secondOrigin.x).toBeCloseTo(100)
    expect(secondOrigin.y).toBeCloseTo(0)

    const byHint = resolveBlockSubEntity(ref, line.objectId, undefined, {
      x: 100.5,
      y: 0,
      z: 0
    })
    expect(byHint).toBeDefined()
    const hintOrigin = new AcGePoint3d(0, 0, 0).applyMatrix4(byHint!.transform)
    expect(hintOrigin.x).toBeCloseTo(100)
  })

  it('hint-prunes elevated nested INSERTs using XY only (#745)', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()

    const cell = new AcDbBlockTableRecord()
    cell.name = 'CELL_745_Z'
    db.tables.blockTable.add(cell)
    // Geometry at z=50 so nested INSERT extents exclude hint z=0.
    const line = new AcDbLine(
      new AcGePoint3d(0, 0, 50),
      new AcGePoint3d(1, 0, 50)
    )
    cell.appendEntity(line)

    const row = new AcDbBlockTableRecord()
    row.name = 'ROW_745_Z'
    db.tables.blockTable.add(row)
    for (const x of [0, 100]) {
      const nested = new AcDbBlockReference('CELL_745_Z')
      nested.position = new AcGePoint3d(x, 0, 0)
      row.appendEntity(nested)
    }

    const ref = new AcDbBlockReference('ROW_745_Z')
    db.tables.blockTable.modelSpace.appendEntity(ref)

    // Sanity: nested INSERT extents sit at z=50, so a full 3D containsPoint
    // with the spatial hint (z: 0) would reject every candidate.
    const nestedRefs = [...row.newIterator()].filter(
      e => e instanceof AcDbBlockReference
    ) as AcDbBlockReference[]
    expect(nestedRefs).toHaveLength(2)
    expect(
      nestedRefs[1]!.geometricExtents.containsPoint({ x: 100.5, y: 0, z: 0 })
    ).toBe(false)

    const byHint = resolveBlockSubEntity(ref, line.objectId, undefined, {
      x: 100.5,
      y: 0,
      z: 0
    })
    expect(byHint).toBeDefined()
    const hintOrigin = new AcGePoint3d(0, 0, 0).applyMatrix4(byHint!.transform)
    expect(hintOrigin.x).toBeCloseTo(100)
    expect(byHint!.entity.objectId).toBe(line.objectId)
  })

  describe('in blocks that insert themselves', () => {
    let db: AcDbDatabase

    beforeEach(() => {
      db = new AcDbDatabase()
      db.createDefaultData()
    })

    const createLine = () =>
      new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(10, 0, 0))

    const insert = (name: string, x: number, y: number) => {
      const reference = new AcDbBlockReference(name)
      reference.position = new AcGePoint3d(x, y, 0)
      return reference
    }

    const addBlock = (name: string, ...content: AcDbEntity[]) => {
      const block = new AcDbBlockTableRecord()
      block.name = name
      db.tables.blockTable.add(block)
      block.appendEntity(content)
    }

    /** Where the block with the sub-entity is placed, for `id`, `id#1`, ... */
    const placesOf = (
      name: string,
      entity: AcDbEntity,
      occurrences: number
    ) => {
      const reference = insert(name, 100, 0)
      db.tables.blockTable.modelSpace.appendEntity(reference)
      return Array.from({ length: occurrences }, (_, i) => {
        const found = resolveBlockSubEntity(
          reference,
          i === 0 ? entity.objectId : `${entity.objectId}#${i}`
        )
        if (!found) return 'none'
        const origin = new AcGePoint3d(0, 0, 0).applyMatrix4(found.transform)
        return `${origin.x},${origin.y}`
      })
    }

    it.each([
      ['before', 0],
      ['before', 3],
      ['after', 0],
      ['after', 3]
    ])(
      'finds a line when the block is inserted %s it, moved by %d',
      (order, offset) => {
        const line = createLine()
        const self = insert('SELF', offset, offset)
        addBlock('SELF', ...(order === 'before' ? [self, line] : [line, self]))
        addBlock('PAIR', insert('SELF', 0, 0), insert('SELF', 0, 20))

        expect(placesOf('SELF', line, 2)).toEqual(['100,0', 'none'])
        expect(placesOf('PAIR', line, 3)).toEqual(['100,0', '100,20', 'none'])
      }
    )

    it('finds lines of blocks that insert each other', () => {
      const lineA = createLine()
      const lineB = createLine()
      addBlock('A', insert('B', 1, 0), lineA, insert('B', 2, 0))
      addBlock('B', insert('A', 0, 5), lineB)

      expect(placesOf('A', lineA, 2)).toEqual(['100,0', 'none'])
      expect(placesOf('A', lineB, 3)).toEqual(['101,0', '102,0', 'none'])
      expect(placesOf('B', lineA, 2)).toEqual(['100,5', 'none'])
      expect(placesOf('B', lineB, 2)).toEqual(['100,0', 'none'])
    })

    it('uses the cursor hint to find the drawn instance of a cyclic block', () => {
      const lineA = createLine()
      const lineB = createLine()
      addBlock('A', insert('B', 0, 0), lineA)
      addBlock('B', insert('A', 0, 5), lineB)
      addBlock('ROOT', insert('A', 0, 0), insert('A', 50, 0))
      const root = insert('ROOT', 100, 0)
      db.tables.blockTable.modelSpace.appendEntity(root)

      for (const line of [lineA, lineB]) {
        for (const x of [100, 150]) {
          const found = resolveBlockSubEntity(root, line.objectId, undefined, {
            x: x + 5,
            y: 0,
            z: 0
          })
          expect(found?.entity).toBe(line)
          const origin = new AcGePoint3d(0, 0, 0).applyMatrix4(found!.transform)
          expect(origin.x).toBeCloseTo(x)
          expect(origin.y).toBeCloseTo(0)
        }
      }
    })

    it('does not resolve or count a circular insert as a sub-entity', () => {
      const back = insert('A', 0, 5)
      addBlock('B', back)
      addBlock('A', insert('B', 0, 0))
      addBlock('ROOT', insert('A', 0, 0), insert('B', 50, 0))
      const root = insert('ROOT', 100, 0)
      db.tables.blockTable.modelSpace.appendEntity(root)

      // ROOT -> A -> B -> A closes the cycle. ROOT -> B -> A is drawn.
      const found = resolveBlockSubEntity(root, back.objectId)
      expect(found?.entity).toBe(back)
      const origin = new AcGePoint3d(0, 0, 0).applyMatrix4(found!.transform)
      expect(origin.x).toBeCloseTo(150)
      expect(resolveBlockSubEntity(root, `${back.objectId}#1`)).toBeUndefined()
    })

    it('still finds a block that is used at several levels', () => {
      const line = createLine()
      addBlock('PART', line)
      addBlock('GROUP', insert('PART', 1, 0), insert('PART', 2, 0))
      addBlock(
        'ROW',
        insert('PART', 0, 30),
        insert('GROUP', 0, 40),
        insert('PART', 0, 50),
        insert('GROUP', 0, 60)
      )

      expect(placesOf('ROW', line, 7)).toEqual([
        '100,30',
        '101,40',
        '102,40',
        '100,50',
        '101,60',
        '102,60',
        'none'
      ])
    })
  })

  it('maps a dimension anonymous-block leaf gsMark back to the owning DIMENSION', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    acdbHostApplicationServices().workingDatabase = db

    const block = new AcDbBlockTableRecord()
    block.name = 'DIM_LEAF'
    db.tables.blockTable.add(block)

    const dim = new AcDbAlignedDimension(
      new AcGePoint3d(0, 0, 0),
      new AcGePoint3d(10, 0, 0),
      new AcGePoint3d(5, 5, 0)
    )
    block.appendEntity(dim)
    dim.recomputeDimBlock()

    const dimBlock = db.tables.blockTable.getAt(dim.dimBlockId!)
    expect(dimBlock).toBeDefined()
    const dimLeaf = [...dimBlock!.newIterator()].find(
      entity => entity.dxfTypeName === 'LINE'
    )
    expect(dimLeaf).toBeDefined()

    const insert = new AcDbBlockReference('DIM_LEAF')
    insert.position = new AcGePoint3d(100, 20, 0)
    db.tables.blockTable.modelSpace.appendEntity(insert)

    const found = resolveBlockSubEntity(insert, dimLeaf!.objectId)
    expect(found).toBeDefined()
    expect(found!.entity).toBe(dim)
    const origin = new AcGePoint3d(0, 0, 0).applyMatrix4(found!.transform)
    expect(origin.x).toBeCloseTo(100)
    expect(origin.y).toBeCloseTo(20)
  })

  it('maps a nested INSERT dimension leaf gsMark to that DIMENSION instance', () => {
    const db = new AcDbDatabase()
    db.createDefaultData()
    acdbHostApplicationServices().workingDatabase = db

    const inner = new AcDbBlockTableRecord()
    inner.name = 'DIM_NESTED'
    db.tables.blockTable.add(inner)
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
    outer.name = 'DIM_OUTER'
    db.tables.blockTable.add(outer)
    const nested = new AcDbBlockReference('DIM_NESTED')
    nested.position = new AcGePoint3d(3, 4, 0)
    outer.appendEntity(nested)

    const insert = new AcDbBlockReference('DIM_OUTER')
    insert.position = new AcGePoint3d(100, 20, 0)
    db.tables.blockTable.modelSpace.appendEntity(insert)

    const found = resolveBlockSubEntity(insert, dimLeaf!.objectId)
    expect(found).toBeDefined()
    expect(found!.entity).toBe(dim)
    const origin = new AcGePoint3d(0, 0, 0).applyMatrix4(found!.transform)
    expect(origin.x).toBeCloseTo(103)
    expect(origin.y).toBeCloseTo(24)
  })
})

describe('mergeAcquiredCenterMarks', () => {
  it('returns the same array when nothing new is hovered', () => {
    const existing = [mark(1), mark(2)]
    expect(mergeAcquiredCenterMarks(existing, [])).toBe(existing)
  })

  it('keeps unique centers and ignores duplicates', () => {
    const existing = [mark(0)]
    const merged = mergeAcquiredCenterMarks(existing, [mark(0), mark(10)])
    expect(merged).toHaveLength(2)
    expect(merged[0]?.x).toBe(0)
    expect(merged[1]?.x).toBe(10)
  })

  it('caps acquired ticks so a fast sweep cannot grow without bound', () => {
    let marks: AcEdOsnapCenterMark[] = []
    for (let i = 0; i < ACED_MAX_ACQUIRED_CENTER_MARKS + 8; i++) {
      marks = mergeAcquiredCenterMarks(marks, [mark(i * 100)])
    }
    expect(marks).toHaveLength(ACED_MAX_ACQUIRED_CENTER_MARKS)
    expect(marks[0]?.x).toBe(8 * 100)
    expect(marks[marks.length - 1]?.x).toBe(
      (ACED_MAX_ACQUIRED_CENTER_MARKS + 7) * 100
    )
  })
})
