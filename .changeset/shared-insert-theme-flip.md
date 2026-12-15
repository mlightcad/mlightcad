---
'@mlightcad/three-renderer': patch
---

Repaint shared INSERT template vertex colours when the canvas background flips.

Title-block linework that is ByLayer on an ACI-7 layer is GPU-instanced in shared-geometry batches outside the origin batch maps. Theme flips previously updated packed batches and unbatched leaves only, so white ink baked under a dark model background stayed invisible on paper layouts (`makeall.dwg` ANSI A/D handle 752). `repaintForegroundMaterials` now walks shared-geometry batches and rewrites their shared `color` attribute.
