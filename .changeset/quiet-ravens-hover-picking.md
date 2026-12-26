---
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/three-renderer': patch
---

Order 3D entity picks by the nearest rendered ray intersection instead of
overlapping entity bounds. Keep 2D boolean hit-testing on the original
early-exit path so selection is unchanged.
