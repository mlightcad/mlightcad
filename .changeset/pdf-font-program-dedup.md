---
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-pdf-core': patch
'@mlightcad/cad-pdf-exporter': patch
'@mlightcad/cad-pdf-plugin': patch
---

Reduce PDF export memory usage on large drawings:

- Font names that resolve to the same font program now share one decoded copy, one fontkit parse and one embedded PDF font instead of keeping a multi-MB CJK face resident (and embedded) once per alias.
- Stroke, fill and gradient draw ops store 2D coordinates as flat `[x0, y0, ...]` number arrays instead of `{ x, y }` object arrays, avoiding millions of boxed point objects and per-point matrix transform allocations during rendering and page painting.
