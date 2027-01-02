---
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-pdf-core': patch
---

Leave the gray background of field values out of PDF export, as AutoCAD does when plotting. It is still shown in the viewer and in HTML export. `background` is removed from `AcPdfMTextGlyphResult`. If a custom glyph provider still returns it, it is not used, and TypeScript reports an error where the result type is written out.
