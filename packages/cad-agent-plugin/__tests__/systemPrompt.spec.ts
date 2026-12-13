import { buildCadAgentSystemPrompt } from '../src/agent/systemPrompt'

// The shared prompt module lives in cad-agent-core but imports these
// summaries straight from cad-script-core, so mock that module too.
jest.mock('@mlightcad/cad-script-core', () => ({
  CAD_SCRIPT_API_SUMMARY: '<<script api>>',
  CAD_REDRAW_SPEC_SUMMARY: '<<redraw spec>>'
}))

jest.mock('@mlightcad/cad-agent-core', () =>
  jest.requireActual('../../cad-agent-core/src/prompt/cadAgentSystemPrompt.ts')
)

describe('buildCadAgentSystemPrompt', () => {
  test.each(['simple', 'high-inference'] as const)(
    'embeds the script API and the image redraw spec (%s)',
    mode => {
      const prompt = buildCadAgentSystemPrompt(mode)
      expect(prompt).toContain('<<script api>>')
      expect(prompt).toContain('IMAGE REDRAW (EVIDENCE-TRACKED)')
      expect(prompt).toContain('<<redraw spec>>')
      expect(prompt).toContain('cad.redraw.draw(spec)')
      expect(prompt).toContain('cad.redraw.compare(spec')
      expect(prompt).not.toContain('{{AGENT_MODE_POLICY}}')
    }
  )

  test('documents the opt-in new_drawing lifecycle tool', () => {
    const prompt = buildCadAgentSystemPrompt('simple')
    expect(prompt).toContain(
      'new_drawing creates a fresh blank, writable drawing'
    )
    expect(prompt).toContain('REPLACES the active document')
    expect(prompt).not.toContain(
      'The only available tool is execute_cad_script'
    )
    expect(prompt).not.toContain('{{NEW_DRAWING_POLICY}}')
  })

  test('omits new_drawing guidance for hosts that opt out', () => {
    const prompt = buildCadAgentSystemPrompt('simple', {
      newDrawing: false
    })
    expect(prompt).not.toContain('new_drawing creates')
    expect(prompt).not.toContain('{{NEW_DRAWING_POLICY}}')
    expect(prompt).toContain('AGENT MODE')
  })

  test('lets an annotated redraw override the ignore-annotation defaults', () => {
    const prompt = buildCadAgentSystemPrompt('simple')
    expect(prompt).toMatch(/OVERRIDES the "ignore dimensions \/ ignore text"/)
    expect(prompt).toMatch(/Never\s+assume millimeters/)
  })

  test('requires pixel compare and gates title-block frames before draw', () => {
    const prompt = buildCadAgentSystemPrompt('simple')
    expect(prompt).toMatch(/required before finishing an image\s+redraw/)
    expect(prompt).toContain('cad.redraw.compare(spec')
    expect(prompt).toContain('compareQueued: cmp')
    expect(prompt).toContain('FRAME GATE')
    expect(prompt).toMatch(/FIRST reply must be a short text question only/)
    expect(prompt).toMatch(/Do not silently default to omitting the frame/)
  })

  test('embeds shared auto-dimensioning guidance with real snapshot types', () => {
    const prompt = buildCadAgentSystemPrompt('simple')
    expect(prompt).toContain('AUTO DIMENSIONING')
    expect(prompt).toContain('Polyline / 2dPolyline')
    expect(prompt).not.toContain('LwPolyline')
    expect(prompt).toContain("tx.createLayer('DIM')")
    expect(prompt).toContain("e.type.includes('Dimension')")
    expect(prompt).toContain('too_many_matches')
  })
})
