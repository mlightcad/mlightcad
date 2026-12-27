---
'@mlightcad/pdf-renderer': patch
'@mlightcad/cad-svg-plugin': patch
---

Keep dashes and gaps apart in PDF and SVG export when the lengths of a linetype do not simply alternate. A pattern with an odd number of lengths, two dashes or two gaps in a row, or a gap first was exported with dashes and gaps swapped or split. In SVG this includes linetypes with text or shapes such as `GAS_LINE` and `FENCELINE1`. Lines whose linetype has only gaps are invisible in the viewer and are no longer exported.
