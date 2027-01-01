---
'@mlightcad/cad-simple-viewer': minor
---

Add an opt-in parsed-model cache provider API and a local IndexedDB demo, with
original source-size metadata. Cache hits reuse parser output only; normal
database conversion and rendering still run on each open. This cache is not a
compact renderer-ready distribution format or a guarantee of faster full
opens.
