---
'@mlightcad/cad-simple-viewer': patch
---

Honour R2000+ DWG entity linetype flags during conversion.

LibreDWG previously reported ByBlock and Continuous overrides as an empty linetype, which the viewer treated as ByLayer. Drawings that omit the LTYPE handle then drew the wrong pattern. Conversion now uses `@mlightcad/data-model` 1.16.28 and `@mlightcad/libredwg-web` 0.9.15 so those overrides match AutoCAD.
