---
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/cad-pdf-core': patch
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-svg-plugin': patch
'@mlightcad/cad-html-exporter': patch
---

Stop multiplying the linetype scale of every entity by the drawing's `CELTSCALE` on screen and in PDF and SVG export. `CELTSCALE` is only the default for new entities; existing ones carry their own linetype scale. The `celtscale` option of `pdf-renderer` now defaults to 1. Headless HTML export (`cad-html-exporter`) now applies the drawing's `LTSCALE`, like the viewer and the other exports.
