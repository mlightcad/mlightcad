---
'@mlightcad/cad-html-core': patch
'@mlightcad/cad-html-plugin': patch
'@mlightcad/cad-html-exporter': patch
'@mlightcad/cad-simple-viewer': patch
---

Add a lineweight option to HTML export (`show`, `hide`, or `follow`). Follow is the default and keeps using the drawing's current LWDISPLAY flag. The Export HTML dialog, `-chtml` prompt, plugin API, and headless exporter all accept the new setting.
