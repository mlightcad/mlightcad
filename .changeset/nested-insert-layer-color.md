---
'@mlightcad/cad-simple-viewer': patch
'@mlightcad/three-renderer': patch
---

Lines and fills on layer 0 of a nested block now take the color of the layer their INSERT is on, and the layer color of one INSERT no longer shows up in other INSERTs of the same block. With line weights shown, layer-0 lines of a block no longer disappear or turn into filled rectangles. Lines already drawn now keep a material that fits their geometry when the weight or linetype of their layer changes.
