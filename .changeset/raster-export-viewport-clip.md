---
'@mlightcad/cad-simple-viewer': patch
---

Clip paper-space viewports in PNG/JPG/BMP export.

Raster export rendered into a WebGL render target without a stencil buffer. Non-rectangular viewport boundaries (VPCLIP) draw through stencil, so exported layouts showed unclipped model content inside the rectangular scissor while the live view stayed clipped.
