jest.mock('@mlightcad/cad-agent-core', () => ({
  createCadToolCatalog: jest.fn(() => [])
}))

jest.mock('../src/agent/flowAgentRuntime.js', () => ({
  createFlowSession: jest.fn(() => ({})),
  ensureFlowGenerationSession: jest.fn(async () => ({}))
}))

jest.mock('../src/core/specialTasks.js', () => ({
  flowPrepareDatabase: jest.fn(),
  flowExportDrawing: jest.fn(),
  flowExportExcel: jest.fn(),
  flowRestoreDrawing: jest.fn()
}))

jest.mock('../src/core/conventionStore.js', () => ({
  loadConventionPacks: jest.fn(() => [])
}))

jest.mock('../src/core/runner.js', () => ({
  runExtraction: jest.fn()
}))

import {
  expectedFlowTool,
  FLOW_EXPORT_TOOL,
  FLOW_EXTRACTION_TOOL,
  FLOW_RESTORE_TOOL,
  FLOW_SCRIPT_TOOL
} from '../src/agent/flowTools'
import { FLOW_TASKS, tasksForTab } from '../src/core/tasks'

describe('cad-flow task catalog', () => {
  test('modification tab sits after generation and exposes modify + auto-dimension', () => {
    const order = FLOW_TASKS.map(task => task.tab).filter(
      (tab, index, all) => all.indexOf(tab) === index
    )
    expect(order.indexOf('generation')).toBeLessThan(
      order.indexOf('modification')
    )
    expect(order.indexOf('modification')).toBeLessThan(
      order.indexOf('conversion')
    )

    const tasks = tasksForTab('modification')
    expect(tasks).toHaveLength(2)
    expect(tasks[0]).toMatchObject({
      id: 'modify-drawing',
      kind: 'modify-drawing'
    })
    expect(tasks[1]).toMatchObject({
      id: 'auto-dimension',
      kind: 'auto-dimension'
    })
  })

  test('expectedFlowTool maps each task kind to its required tool', () => {
    expect(expectedFlowTool(FLOW_TASKS.find(task => task.id === 'bom')!)).toBe(
      FLOW_EXTRACTION_TOOL
    )
    expect(
      expectedFlowTool(FLOW_TASKS.find(task => task.id === 'restore-image')!)
    ).toBe(FLOW_RESTORE_TOOL)
    expect(
      expectedFlowTool(FLOW_TASKS.find(task => task.id === 'modify-drawing')!)
    ).toBe(FLOW_SCRIPT_TOOL)
    expect(
      expectedFlowTool(FLOW_TASKS.find(task => task.id === 'auto-dimension')!)
    ).toBe(FLOW_SCRIPT_TOOL)
    expect(
      expectedFlowTool(FLOW_TASKS.find(task => task.id === 'to-pdf')!)
    ).toBe(FLOW_EXPORT_TOOL)
  })
})
