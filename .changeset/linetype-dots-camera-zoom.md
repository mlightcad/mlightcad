---
'@mlightcad/three-renderer': patch
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-svg-plugin': patch
'@mlightcad/cad-editor': patch
'@mlightcad/cad-script-core': patch
---

Fix AutoCAD zero-length linetype dots (DOT/DIVIDE) so they no longer inflate the dash period, share an instance camera-zoom uniform for line-pattern LOD after batch clone, and expose MTEXT `extentsHeight` in the property palette and script geometry.
