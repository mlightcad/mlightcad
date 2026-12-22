---
'@mlightcad/three-renderer': minor
'@mlightcad/cad-simple-viewer': minor
'@mlightcad/cad-html-core': minor
'@mlightcad/cad-html-plugin': minor
'@mlightcad/cad-html-exporter': minor
'@mlightcad/cad-svg-plugin': patch
'@mlightcad/pdf-renderer': minor
'@mlightcad/cad-pdf-core': patch
'@mlightcad/cad-pdf-plugin': patch
'@mlightcad/cad-pdf-exporter': patch
---

Align entity draw order with AutoCAD `SORTENTSTABLE` across the live viewer, offline HTML export, SVG export, and PDF export without shifting geometry Z:

- Apply draw order via `drawOrderKey` attributes and shader depth shifts so coplanar hatches stay locked to their boundaries in tilted 3D views; ACEX snapshot v7 carries per-vertex `drawOrderKeys` (backward-compatible with v6).
- Remove the hardcoded `ACTR_HATCH_TIER_Z` (`-50`) hatch tier and traverse model space, paper space, and blocks with `AcDbBlockTableRecord.newDrawOrderIterator()` (`SORTENTSTABLE` / `$SORTENTS`).
- Honor `HPDRAWORDER` (default `3`, behind boundary) in `HATCH` with in-place GPU draw-order key updates (`AcEdBaseView.syncBlockDrawOrder`), and preserve original stroke draw order in `pdfhatch`.
- Interleave paper-space `VIEWPORT` model content and borders at each viewport's exact paper-space draw-order slot in PDF export.
