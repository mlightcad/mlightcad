import { AUTO_DIMENSIONING_GUIDANCE } from '../src/prompt/autoDimensioningGuidance'
import { buildCadAgentSystemPrompt } from '../src/prompt/cadAgentSystemPrompt'

jest.mock('@mlightcad/cad-script-core', () => ({
  CAD_SCRIPT_API_SUMMARY: '<<script api>>',
  CAD_REDRAW_SPEC_SUMMARY: '<<redraw spec>>'
}))

describe('AUTO_DIMENSIONING_GUIDANCE', () => {
  test('uses snapshot type names and the standard DIM layer', () => {
    expect(AUTO_DIMENSIONING_GUIDANCE).toContain('Polyline / 2dPolyline')
    expect(AUTO_DIMENSIONING_GUIDANCE).not.toContain('LwPolyline')
    expect(AUTO_DIMENSIONING_GUIDANCE).toContain("createLayer('DIM')")
    expect(AUTO_DIMENSIONING_GUIDANCE).not.toMatch(/\bDIMS\b/)
    expect(AUTO_DIMENSIONING_GUIDANCE).toContain(
      "e.type.includes('Dimension')"
    )
  })

  test('is embedded by buildCadAgentSystemPrompt', () => {
    const prompt = buildCadAgentSystemPrompt('simple')
    expect(prompt).toContain(AUTO_DIMENSIONING_GUIDANCE)
  })
})
