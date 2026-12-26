---
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/cad-editor': patch
---

Rebuild text after missing-font replacement without regenerating the drawing, filter replacement fonts by inferred SHX or mesh type, show replacement names with the catalog alias that matches the current UI language, and keep the entity process counter balanced so font refresh no longer logs a negative-count warning.
