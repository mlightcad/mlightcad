---
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/three-renderer': patch
---

Stop hover, click and object snap from finding geometry on layers that are off or frozen, or frozen in the paper-space viewport under the cursor. A block reference is still found by its visible parts.
