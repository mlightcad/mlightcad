---
'@mlightcad/three-renderer': patch
---

Draw the TrueType text of a complex linetype along the line inside a block. All letters were drawn at the insertion point of the block. The bounds of such a block, used by zoom extents and selection, no longer apply the block transform twice to linetype text and shapes.
