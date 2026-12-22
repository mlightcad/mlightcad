---
'@mlightcad/three-renderer': patch
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-pdf-core': patch
---

Shade field-backed TEXT and ATTRIB values with AutoCAD's gray field background, so title-block attributes such as FILENAME and DATE show their gray fill with the value text still readable — in the viewer, in HTML export (where the fill used to cover the text) and in PDF export (where it was missing).
