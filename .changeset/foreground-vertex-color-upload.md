---
'@mlightcad/three-renderer': patch
---

Upload rewritten ACI-7 vertex colours after a layout background change.

Continuous ByLayer lines pack RGB in a colour buffer. Batching records GPU uploads with `addUpdateRange`; rewriting those colours on a paper-to-model switch only set `needsUpdate`, so three.js skipped the rewritten spans and left the paper-space black on the GPU. The lines then disappeared on the dark model canvas until a later full upload. Colour rewrites now record the changed span so the inverted foreground reaches the GPU immediately.
