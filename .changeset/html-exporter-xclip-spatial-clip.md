---
'@mlightcad/cad-html-exporter': patch
'@mlightcad/three-renderer': patch
---

Preserve INSERT XCLIP (`userData.spatialClip`) when the headless HTML exporter splits multi-layer block references into per-layer fragments, matching the live viewer so offline HTML applies spatial filters. Also harden nested XCLIP display-boundary draws under block-line coalesce: standalone primitive hooks for real line entities, and `addChild` skips coalesced stand-ins so older data-model builds do not crash.
