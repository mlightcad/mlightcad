---
'@mlightcad/cad-simple-viewer': patch
---

Include paper-space viewport model content in PNG/JPG/BMP export.

Raster export previously called `renderObject`, which draws only the active layout and leaves model space blank. Paper layouts show model space through viewports, so exporting a sheet (e.g. `makeall.dwg` ANSI A) produced an empty frame center. Export now uses `renderForExport` (paper + viewports) and matches layout CSS size to the offscreen render target for correct scissor mapping.
