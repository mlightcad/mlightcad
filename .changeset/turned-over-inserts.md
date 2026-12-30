---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-html-core': patch
---

Draw the fills and TrueType text of block references with the normal 0,0,-1 or a negative Z scale, and the fills of mirrored block references inside other blocks. They were missing on screen. Also keep pattern hatches of mirrored block references in exported HTML.
