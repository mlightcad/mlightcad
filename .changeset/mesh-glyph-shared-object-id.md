---
'@mlightcad/three-renderer': patch
---

Fix TABLE / INSERT text disappearing: rebuilding one TEXT/MTEXT no longer removes the mesh glyphs of the other texts that share the same selectable object id, so every table cell text renders again.
