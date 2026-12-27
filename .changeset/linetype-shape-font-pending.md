---
'@mlightcad/three-renderer': patch
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/cad-html-exporter': patch
'@mlightcad/cad-pdf-exporter': patch
---

Draw the SHAPE symbols of complex linetypes (for example from `ltypeshp.shx`) when their shape file has not loaded yet. Headless PNG and HTML exports drew only the dashes of such lines, and the viewer drew the symbols only when the shape file happened to be loaded already. Shape files referenced by the drawing are now preloaded at open time in the viewer and in the HTML and PDF exporters.
