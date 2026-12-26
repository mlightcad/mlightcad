---
'@mlightcad/three-renderer': patch
---

Draw MTEXT with a background mask at its own position inside blocks. The text was mistaken for a complex linetype symbol, so equal texts were all drawn at the position of the first one, and texts of nested blocks lost the transform of the nested insert. Equal cell texts of a table without a block had the same problem.
