import { AcDbDatabase } from '@mlightcad/data-model'

import { createCadToolCatalog, createDatabaseSession } from '../src'

describe('createCadToolCatalog new_drawing', () => {
  test('is opt-in even when the session supports document creation', () => {
    const session = createDatabaseSession(new AcDbDatabase())
    expect(createCadToolCatalog(session).map(tool => tool.name)).toEqual([
      'execute_cad_script'
    ])
  })

  test('is absent when the session has no newDrawing hook', () => {
    const session = createDatabaseSession(new AcDbDatabase())
    const { newDrawing: _newDrawing, ...withoutHook } = session
    expect(
      createCadToolCatalog(withoutHook, { allowNewDrawing: true })
    ).toHaveLength(1)
  })

  test('returns a ToolResult error instead of throwing', async () => {
    const session = createDatabaseSession(new AcDbDatabase())
    session.newDrawing = async () => {
      throw new Error('no viewer')
    }
    const tool = createCadToolCatalog(session, {
      allowNewDrawing: true
    }).find(entry => entry.name === 'new_drawing')
    const result = await tool!.execute({})
    expect(result).toMatchObject({
      success: false,
      message: 'Could not create a new drawing.',
      error: 'no viewer'
    })
  })
})
