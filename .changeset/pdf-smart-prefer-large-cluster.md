---
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-pdf-core': patch
'@mlightcad/cad-pdf-plugin': patch
'@mlightcad/cad-pdf-exporter': patch
---

Fix PDF model-space Smart framing choosing a dense far stray island by drawable count (问题二). When count and weight disagree, prefer the spatially larger side unless that side is giant-dominated (≤2 boxes or one box owns ≥85% of its weight), and recompute the peel median from the current candidates so a tiny-island median cannot shred the real site afterward.
