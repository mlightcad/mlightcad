/**
 * CAD agent system prompt.
 *
 * The prompt is shared through `@mlightcad/cad-agent-core` so every host that
 * runs a `cad.redraw` agent (this plugin's chat and cad-flow's generation
 * task) uses the exact same routing, spec format and compare loop.
 */
export {
  buildCadAgentSystemPrompt,
  CAD_AGENT_SYSTEM_PROMPT,
  type CadAgentMode,
  type CadAgentSystemPromptOptions
} from '@mlightcad/cad-agent-core'
