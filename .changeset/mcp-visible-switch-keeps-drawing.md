---
'@mlightcad/cad-mcp-server': patch
---

Keep the opened drawing when a tool call switches `visible` (headed/headless): the rebuilt session now replays the last `open_drawing` path instead of silently falling back to a blank `Untitled` drawing, which made agents report that the DWG could not be opened.
