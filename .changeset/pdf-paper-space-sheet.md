---
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-simple-viewer': patch
---

Plot paper-space PDF pages to the layout sheet instead of the entity extents, whatever the page setup's plot area is. The viewer's paper background and PDF export now share `acdbResolveLayoutSheet` from `@mlightcad/data-model`, which places the sheet like AutoCAD: offset by the printable margins and plot offset, and sized by the plot scale. PDF pages apply the same plot scale.
