---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/cad-html-exporter': patch
'@mlightcad/pdf-renderer': patch
---

Keep IMAGE path labels under later WIPEOUTs via per-entity draw-order Z bands (including mesh-glyph flush and ordered HTML-export commits), rename draw-order / direct-batch helpers to `actr*` prefixes, and accept JPEG as well as PNG when embedding converted OLE rasters in PDF.
