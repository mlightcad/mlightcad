---
'@mlightcad/three-renderer': patch
---

Keep the background mask of a selected or hovered MTEXT in its colour, as AutoCAD does, so only the text takes the highlight colour. A mask with a fill colour of its own used to take the highlight colour like the text, so the selected text turned into a solid box, and inside blocks the mask covered its text. Compare display leaves these masks alone too. Needs `@mlightcad/data-model` with `AcGiSubEntityTraits.isTextMask`.
