---
'@mlightcad/cad-simple-viewer': minor
'@mlightcad/cad-editor': minor
'@mlightcad/cad-pdf-core': patch
'@mlightcad/cad-pdf-exporter': patch
'@mlightcad/cad-html-exporter': minor
'@mlightcad/cad-simple-viewer-cli': minor
---

Default `drawNoPlotLayers` to `true` when opening drawings and exporting HTML (desktop AutoCAD screen semantics). PDF export still omits no-plot layers by default (AutoCAD plot).
