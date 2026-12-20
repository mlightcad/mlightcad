---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/cad-html-exporter': patch
'@mlightcad/pdf-renderer': patch
---

Resolve ByLayer lineweights from the layer table for LWDISPLAY so entities on layers with absolute millimetre weights (for example colorwh Viewports) show fat strokes instead of staying 1px hairlines. Keep rectangular viewport borders as AutoCAD device hairlines so they do not pick up the Viewports layer weight.
