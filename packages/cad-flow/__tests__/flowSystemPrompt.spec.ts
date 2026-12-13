jest.mock('@mlightcad/cad-agent-core', () =>
  jest.requireActual(
    '../../cad-agent-core/src/prompt/autoDimensioningGuidance.ts'
  )
)

import { AUTO_DIMENSIONING_GUIDANCE } from '@mlightcad/cad-agent-core'

import { buildFlowSystemPrompt } from '../src/agent/flowSystemPrompt'

describe('buildFlowSystemPrompt', () => {
  test('embeds shared auto-dimensioning guidance for the Auto Dimensioning task', () => {
    const prompt = buildFlowSystemPrompt('en')
    expect(prompt).toContain(AUTO_DIMENSIONING_GUIDANCE)
    expect(prompt).toContain('Task type is "Auto Dimensioning"')
    expect(prompt).toContain('Polyline / 2dPolyline')
    expect(prompt).not.toContain('LwPolyline')
  })
})
