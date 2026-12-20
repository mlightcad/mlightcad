---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-simple-viewer': patch
---

Fit the 2D camera depth band to packed draw-order Z even when a drawing contains corrupt ~1e83 vertices, and ignore those vertices in ZOOM Extents, so large drawings stay visible after entity Z stacking.
