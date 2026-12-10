---
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-pdf-core': patch
'@mlightcad/cad-pdf-plugin': patch
---

Frame PDF model-space Smart/Extents from painted draw-op world bounds (like canvas Zoom Extents batch geometry) instead of maintained entity AABBs that INSERT matrix leftovers can inflate to multi-km (问题四 corner-shrink). Keep Zoom Smart preprocess, nearby absorb, and 2% fit slack for page margin.
