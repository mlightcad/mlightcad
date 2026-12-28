---
'@mlightcad/pdf-renderer': patch
---

Keep the layers of an exported PDF apart when a layer name is a number. Layer `0` shared a resource name with the first layer whose name has a space or another special character, so hiding one of them in the PDF also hid the other, and a frozen layer could take the content of layer `0` with it. PDF export also treats layer names that differ only in case or surrounding whitespace as the same layer, as AutoCAD does, and uses short resource names for long layer names.
