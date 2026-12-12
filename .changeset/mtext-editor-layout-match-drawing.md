---
'@mlightcad/cad-simple-viewer': patch
---

Fix the inline MTEXT/TEXT editor so its layout matches the drawing: forward the entity's line spacing style (DXF 73), honor TEXT entity `widthFactor` (DXF 41) over the STYLE table, and stop inventing a wrap column for single-line TEXT so the last CJK glyph no longer soft-wraps onto a second line. The editor now renders through the same `AcTrMTextRenderer` singleton as the in-scene text so glyph advances and soft-wrap decisions stay identical.
