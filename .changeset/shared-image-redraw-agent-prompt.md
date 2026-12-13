---
'@mlightcad/cad-agent-core': minor
'@mlightcad/cad-agent-plugin': patch
---

Share the CAD agent system prompt and image redraw hints through
`cad-agent-core` so non-chat hosts can run the same `cad.redraw` agent loop as
the in-app CAD Agent plugin. Adds `CAD_AGENT_SYSTEM_PROMPT`,
`buildCadAgentSystemPrompt`, `IMAGE_REDRAW_HINT`, `appendImageRedrawHint` and a
batch (no-questions) hint variant for unattended image redraws.
`buildCadAgentSystemPrompt` accepts `{ newDrawing: false }` for hosts whose tool
catalog does not expose `new_drawing`. The plugin's behavior is unchanged; its
prompt modules now re-export the shared ones.
