---
'@mlightcad/cad-html-core': minor
'@mlightcad/cad-html-plugin': minor
'@mlightcad/cad-html-exporter': minor
'@mlightcad/pdf-renderer': patch
---

Preserve translucent SOLID / hatch mesh opacity in ACEX snapshot v6 (`F_MESH_OPACITY`), skip fully transparent IMAGE frame placeholders on HTML export, and omit clear pick-only fills from PDF so missing IMAGE frames no longer paint opaque rectangles. ACEC geometry splits now keep opacity, vertex colours, and foreground flags.
