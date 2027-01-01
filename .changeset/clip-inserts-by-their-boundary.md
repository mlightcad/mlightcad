---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/cad-html-exporter': patch
---

Clip block references by the real XCLIP boundary on screen and in HTML export. Concave boundaries, boundaries that cross themselves and inverted clips, clipped inserts inside blocks and TrueType text are now cut correctly. Clipped inserts are drawn in the common batches, so drawings with many of them need far fewer draw calls.
