---
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-pdf-core': patch
'@mlightcad/cad-pdf-plugin': patch
---

Fix PDF model-space Smart framing framing the whole Extents union. The dominant cluster is now chosen by drawable-subtree count (weight only breaks a tie), so a few giant INSERTs such as site-wide axis grids can no longer outvote tens of thousands of real drawables, and a tiny far stray group is peeled even when sparse bridged candidates keep the raw gap below the 20%-of-span gate. Smart pages that used to match Extents now frame the actual drawing.
