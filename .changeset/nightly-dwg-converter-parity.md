---
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/cad-pdf-exporter': patch
'@mlightcad/cad-html-exporter': patch
---

Apply paper-space millimetre lineweights before PNG/JPG/BMP export so layout stroke widths stay correct when the snapshot happens before the next live paint. Parse complex linetype text styles from `@mlightcad/libredwg-web` 0.10.4 so LibreDWG matches the commercial DWG converter.
