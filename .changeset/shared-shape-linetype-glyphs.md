---
'@mlightcad/three-renderer': patch
---

Render identical SHAPE symbols of a complex linetype once per line, as TEXT labels already are. A line with a short pattern such as BATTING no longer renders thousands of equal symbols one by one. Symbols whose text styles differ only in the oblique angle are no longer drawn alike in blocks.
