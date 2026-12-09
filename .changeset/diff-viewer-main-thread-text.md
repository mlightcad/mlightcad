---
'@mlightcad/cad-diff-viewer': minor
---

`AcApDiffViewer` now renders MText on the main thread by default, matching `MlCadViewer`. Worker-pool text rendering parses mesh fonts once per pool worker, so text-heavy drawings could exhaust renderer memory and crash the tab while a pane opened. Hosts that prefer the faster worker path can pass the new `useMainThreadDraw: false` option.
