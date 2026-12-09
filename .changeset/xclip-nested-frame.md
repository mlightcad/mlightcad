---
'@mlightcad/three-renderer': patch
---

Fix INSERTs with a spatial filter (XCLIP) disappearing from the canvas when the block contains another clipped INSERT. The nested clip frame was attached as an internal line placeholder and threw, and the top-level clip frame had no layer so the scene rejected it; both frames now become real lines on layer 0 (inheriting the INSERT layer), so clipped floor plans show on screen the same way they print to PDF.
