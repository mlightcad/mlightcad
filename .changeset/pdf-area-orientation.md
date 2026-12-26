---
'@mlightcad/cad-pdf-core': minor
'@mlightcad/cad-pdf-plugin': minor
'@mlightcad/cad-pdf-exporter': minor
'@mlightcad/cad-simple-viewer-cli': minor
'@mlightcad/cad-script-core': minor
'@mlightcad/cad-agent-core': minor
'@mlightcad/cad-script-plugin': minor
'@mlightcad/cad-simple-viewer': minor
'@mlightcad/pdf-renderer': minor
---

PDF export gains `paperSpaceArea` (`layout` / `extents`) and `orientation` (`default` / `landscape` / `portrait`) in the `cpdf` dialog, `-cpdf`, the headless exporter and `cad.file.savePdf`; the defaults keep the current output. The `cpdf` dialog is now a compact two-column form with explanations in tooltips. `-cpdf` asks two more questions at the end, so existing scripts must add two answers or empty lines after the color mode.
