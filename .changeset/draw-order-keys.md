---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/cad-html-core': minor
'@mlightcad/cad-html-plugin': minor
'@mlightcad/cad-html-exporter': minor
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-pdf-core': patch
'@mlightcad/cad-pdf-plugin': patch
'@mlightcad/cad-pdf-exporter': patch
---

Keep coplanar hatches on their boundaries in tilted views by applying draw order as a depth key instead of a Z offset. ACEX snapshot v7 carries per-vertex `drawOrderKeys` so the offline HTML viewer applies the same depth shift (v6 files still open), and the orbit camera leaves room for it. Entities that commit after an async draw keep their database order against direct-append entities in the live viewer and the headless HTML exporter. PDF export keeps a hatched INSERT on its own draw-order slot while viewports paint model roots in the same order as the model page.
