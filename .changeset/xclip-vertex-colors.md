---
'@mlightcad/three-renderer': patch
---

Keep packed vertex colours when CPU-clipping XCLIP'd fills and lines.

Spatially clipped INSERTs keep coalesced fills and LineSegments unbatched. CPU truncation rebuilt those buffers with only `position`, so vertex-colour materials drew black on the dark model-space canvas. The same black ink remained visible on white paper layouts. Clipping now interpolates `color` (and other per-vertex attributes) and copies vertex-colour binding metadata onto the truncated buffers.
