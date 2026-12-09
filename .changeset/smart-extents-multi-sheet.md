---
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-html-core': patch
'@mlightcad/cad-svg-plugin': patch
---

Smart extents no longer drop whole drawing sheets: when model space holds several sheets side by side, the Smart zoom and the PDF / HTML / SVG export framing now keep every sheet instead of treating the second one as an outlier, so "Export to PDF" with default options prints all sheets on the model-space page.
