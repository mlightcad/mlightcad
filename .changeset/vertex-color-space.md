---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-html-core': patch
'@mlightcad/cad-html-plugin': patch
---

Draw solid lines and fills in the exact color of the entity or layer. Colors that are not pure (grays, orange, brown) came out lighter than in the file, for example `#FF8000` as `#FFBC00`, on screen, in PNG/JPG/BMP exports and in the offline HTML viewer. The same goes for the base color of shaded meshes. A selected fill in a block or a shaded mesh is now drawn in the plain highlight color.
