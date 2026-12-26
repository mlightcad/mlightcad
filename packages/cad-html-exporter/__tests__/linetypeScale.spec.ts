import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbLine,
  AcDbLinetypeTableRecord,
  AcGePoint3d
} from '@mlightcad/data-model'
import { FontManager } from '@mlightcad/mtext-renderer'
import { AcTrRenderer } from '@mlightcad/three-renderer'
import * as THREE from 'three'

import { convertDatabaseToSnapshot } from '../src/convertDatabase'
import { fakeShx, REQUIRED_FACES } from './helpers/strictFonts'

/** A drawing with one line, two units on and one off, linetype scale 0.5. */
function createDashedDatabase() {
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
  const line = new AcDbLine(new AcGePoint3d(0, 0, 0), new AcGePoint3d(60, 0, 0))
  line.lineType = 'DASH2GAP1'
  line.linetypeScale = 0.5
  db.tables.blockTable.modelSpace.appendEntity(line)
  return { db, line }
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

describe('headless HTML linetype scale', () => {
  let fontsDir: string

  beforeEach(async () => {
    jest.spyOn(console, 'info').mockImplementation(() => {})
    FontManager.instance.release()
    fontsDir = await mkdtemp(join(tmpdir(), 'acex-linetype-scale-'))
    // createDefaultData adds a text style that uses simkai.
    for (const face of [...REQUIRED_FACES, 'simkai']) {
      await writeFile(join(fontsDir, `${face}.shx`), fakeShx())
    }
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    await rm(fontsDir, { recursive: true, force: true })
  })

  it('uses LTSCALE and the scale of the entity, not CELTSCALE', async () => {
    const createForExport = AcTrRenderer.createForExport.bind(AcTrRenderer)
    let renderer: AcTrRenderer | undefined
    jest.spyOn(AcTrRenderer, 'createForExport').mockImplementation(options => {
      renderer = createForExport(options)
      return renderer
    })
    const { db, line } = createDashedDatabase()
    db.ltscale = 4
    db.celtscale = 3

    await convertDatabaseToSnapshot(db, {
      exportLayouts: false,
      fontsDir,
      fontsMode: 'strict-offline'
    })

    expect(renderer).toBeDefined()
    expect(drawnPattern(line, renderer!)).toEqual([4, -2])
  })
})
