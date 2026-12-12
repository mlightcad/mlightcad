---
'@mlightcad/cad-simple-viewer': patch
---

Fix inline TEXT editing so the editor matches the drawn annotative presentation (anchor, attachment, height, rotation) without baking the CANNOSCALE-scaled height into the entity, and so justify changes and per-scale context anchors commit correctly.
