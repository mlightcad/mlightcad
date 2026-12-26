jest.mock('../src/editor/input/ui/AcEdMTextEditor', () => ({
  AcEdMTextEditor: { getActiveInputBox: jest.fn(() => null) }
}))

jest.mock('three/examples/jsm/libs/stats.module.js', () => ({
  __esModule: true,
  default: class StatsMock {}
}))

import {
  AcDbDatabase,
  AcDbLine,
  AcDbLinetypeTableRecord,
  acdbHostApplicationServices,
  AcGePoint3d
} from '@mlightcad/data-model'
import { AcTrRenderer } from '@mlightcad/three-renderer'
import * as THREE from 'three'

import { AcApDocManager, AcTrView2d } from '../src'

function createDatabase() {
  const db = new AcDbDatabase()
  acdbHostApplicationServices().workingDatabase = db
  db.createDefaultData()
  db.tables.linetypeTable.add(
    new AcDbLinetypeTableRecord({
      name: 'DASH2GAP1',
      standardFlag: 0,
      description: '',
      totalPatternLength: 3,
      pattern: [
        { elementLength: 2, elementTypeFlag: 0 },
        { elementLength: -1, elementTypeFlag: 0 }
      ]
    })
  )
  return db
}

function appendDashedLine(db: AcDbDatabase, linetypeScale?: number) {
  const line = new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(60, 0, 0))
  line.lineType = 'DASH2GAP1'
  if (linetypeScale != null) {
    line.linetypeScale = linetypeScale
  }
  db.tables.blockTable.modelSpace.appendEntity(line)
  return line
}

/** A document manager and a view with only what the HEADER handler needs. */
function bindDocument(db: AcDbDatabase) {
  const renderer = AcTrRenderer.createForExport()
  const view = Object.create(AcTrView2d.prototype) as AcTrView2d
  Object.assign(view, { _renderer: renderer })
  const doc = { database: db }
  const manager = Object.create(AcApDocManager.prototype)
  Object.assign(manager, {
    _openFileProgress: { handle: jest.fn() },
    _sessions: [{ doc, context: { view } }]
  })
  manager.bindOpenProgress(doc)
  return renderer
}

function drawnPattern(line: AcDbLine, renderer: AcTrRenderer) {
  const drawn = line.worldDraw(renderer) as unknown as THREE.Object3D
  let pattern: number[] | undefined
  drawn.traverse(object => {
    const material = (object as THREE.Line).material as THREE.ShaderMaterial
    pattern ??= material?.uniforms?.pattern?.value
  })
  return pattern
}

describe('AcApDocManager linetype scales', () => {
  it('does not multiply the linetype scale of existing entities by CELTSCALE', async () => {
    const db = createDatabase()
    db.ltscale = 2
    db.celtscale = 3
    const one = appendDashedLine(db, 1)
    const half = appendDashedLine(db, 0.5)
    const renderer = bindDocument(db)

    await db.regen()

    expect(drawnPattern(one, renderer)).toEqual([4, -2])
    expect(drawnPattern(half, renderer)).toEqual([2, -1])
  })

  it('applies CELTSCALE once to a new entity', async () => {
    const db = createDatabase()
    db.celtscale = 3
    const renderer = bindDocument(db)
    await db.regen()

    const line = appendDashedLine(db)

    expect(line.linetypeScale).toBe(3)
    expect(drawnPattern(line, renderer)).toEqual([6, -3])
  })
})
