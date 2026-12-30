# @mlightcad/cad-html-exporter

## 1.9.1

### Patch Changes

- 856d70c: Stop multiplying the linetype scale of every entity by the drawing's `CELTSCALE` on screen and in PDF and SVG export. `CELTSCALE` is only the default for new entities; existing ones carry their own linetype scale. The `celtscale` option of `pdf-renderer` now defaults to 1. Headless HTML export (`cad-html-exporter`) now applies the drawing's `LTSCALE`, like the viewer and the other exports.
- 91236ab: Draw the SHAPE symbols of complex linetypes (for example from `ltypeshp.shx`) when their shape file has not loaded yet. Headless PNG and HTML exports drew only the dashes of such lines, and the viewer drew the symbols only when the shape file happened to be loaded already. Shape files referenced by the drawing are now preloaded at open time in the viewer and in the HTML and PDF exporters.
- fe38675: Interleave paper-space viewport model content with paper entities in AutoCAD draw order so later paper hatches, wipeouts, and title text cover the viewport in the live viewer and HTML export.
- feat: adds AutoCAD-style paper backgrounds, SORTENTSTABLE draw order across the viewer and exports, and PDF plotting options for layout area, orientation, and PLOTOFFSET. Fixes complex linetypes, nested block colors, masked MTEXT, and picking on hidden layers, and makes raster exports match the screen
- fe38675: Align entity draw order with AutoCAD `SORTENTSTABLE` across the live viewer and HTML, SVG, and PDF export:
  - Remove the hardcoded `ACTR_HATCH_TIER_Z` (`-50`) hatch tier and traverse model space, paper space, and blocks with `AcDbBlockTableRecord.newDrawOrderIterator()` (`SORTENTSTABLE` / `$SORTENTS`).
  - Honor `HPDRAWORDER` (default `3`, behind boundary) in `HATCH` with in-place GPU draw-order key updates (`AcEdBaseView.syncBlockDrawOrder`), and preserve original stroke draw order in `pdfhatch`.
  - Interleave paper-space `VIEWPORT` model content and borders at each viewport's exact paper-space draw-order slot in PDF export.

- Updated dependencies [cfdd45e]
- Updated dependencies [6f9628a]
- Updated dependencies [e7e44e1]
- Updated dependencies [91236ab]
- Updated dependencies [6139d56]
- Updated dependencies [e473669]
- Updated dependencies [f759280]
- Updated dependencies [5cc5c97]
- Updated dependencies [fe38675]
- Updated dependencies [6cd89e0]
- Updated dependencies [b2ce50d]
- Updated dependencies [4a9d46f]
- Updated dependencies [df393eb]
- Updated dependencies
- Updated dependencies [9b2a2fc]
- Updated dependencies [fe38675]
  - @mlightcad/three-renderer@1.9.1
  - @mlightcad/cad-html-core@1.9.1

## 1.9.0

### Minor Changes

- d8a2dcc: Batch true-color solids onto shared vertex-colour materials (ACEX snapshot v5), keep ACI-7 ink remappable when co-batched with absolute RGB, and add optional `fitBox` framing for HTML/PDF export.
- 3851903: Preserve translucent SOLID / hatch mesh opacity in ACEX snapshot v6 (`F_MESH_OPACITY`), skip fully transparent IMAGE frame placeholders on HTML export, and omit clear pick-only fills from PDF so missing IMAGE frames no longer paint opaque rectangles. ACEC geometry splits now keep opacity, vertex colours, and foreground flags.
- c541e98: Default `drawNoPlotLayers` to `true` when opening drawings and exporting HTML (desktop AutoCAD screen semantics). PDF export still omits no-plot layers by default (AutoCAD plot).
- ab2390f: Keep coplanar hatches on their boundaries in tilted views by applying draw order as a depth key instead of a Z offset. ACEX snapshot v7 carries per-vertex `drawOrderKeys` so the offline HTML viewer applies the same depth shift (v6 files still open), and the orbit camera leaves room for it. Entities that commit after an async draw keep their database order against direct-append entities in the live viewer and the headless HTML exporter. PDF export keeps a hatched INSERT on its own draw-order slot while viewports paint model roots in the same order as the model page.
- feat: adds AutoCAD-compatible Block Editor (BEDIT) and BLOCK definition, a browser-only CAD Flow AI workflow showcase, and 3DORBIT with configurable drag-zoom and touch navigation. ACEX snapshots v5–v7 batch true-color solids, preserve mesh opacity, and carry draw-order depth keys so hatches stay on their boundaries. Paper viewports, PDF layout/memory, lineweights, and POINTCLOUD entities also improve across live view and HTML/PDF export

### Patch Changes

- 8dd6b8b: Keep IMAGE path labels under later WIPEOUTs via per-entity draw-order Z bands (including mesh-glyph flush and ordered HTML-export commits), rename draw-order / direct-batch helpers to `actr*` prefixes, and accept JPEG as well as PNG when embedding converted OLE rasters in PDF.
- d27e506: Keep HTML export from regenerating the live drawing, and capture the same stroke widths the viewer currently displays instead of forcing plot lineweights.
- 81f9cd0: Resolve ByLayer lineweights from the layer table for LWDISPLAY so entities on layers with absolute millimetre weights (for example colorwh Viewports) show fat strokes instead of staying 1px hairlines. Keep rectangular viewport borders as AutoCAD device hairlines so they do not pick up the Viewports layer weight.
- Updated dependencies [d8a2dcc]
- Updated dependencies [3851903]
- Updated dependencies [9139554]
- Updated dependencies [ebf52f6]
- Updated dependencies [432c3bc]
- Updated dependencies [24ab869]
- Updated dependencies [ab2390f]
- Updated dependencies [60e9388]
- Updated dependencies [8dd6b8b]
- Updated dependencies [0203251]
- Updated dependencies [4e38f41]
- Updated dependencies [e939918]
- Updated dependencies [0b5accf]
- Updated dependencies [3e31a54]
- Updated dependencies [9264d44]
- Updated dependencies [81f9cd0]
- Updated dependencies [2b839a0]
- Updated dependencies
- Updated dependencies [53276b3]
- Updated dependencies [b0b338a]
- Updated dependencies [c83f1c3]
  - @mlightcad/three-renderer@1.9.0
  - @mlightcad/cad-html-core@1.9.0

## 1.8.8

### Patch Changes

- feat: adds HTML host orbit camera positioning with world-to-clip reporting, and fixes the inline MTEXT/TEXT editor so layout matches the drawing (line spacing, widthFactor, annotative alignment, no spurious wrap). Sibling TABLE/INSERT text stays visible when one glyph rebuilds, and MCP keeps the opened drawing across headed/headless visible switches
- Updated dependencies
  - @mlightcad/cad-html-core@1.8.8
  - @mlightcad/three-renderer@1.8.8

## 1.8.7

### Patch Changes

- feat: extends the HTML host bridge with 2D camera controls (set-camera, pan, fit-bounds), opt-in camera reporting with world-to-CSS transforms, and zoom-at for anchoring zoom on a CSS pixel. Also improves the MCP server setup guide and tool auto-triggering
- Updated dependencies
  - @mlightcad/cad-html-core@1.8.7
  - @mlightcad/three-renderer@1.8.7

## 1.8.6

### Patch Changes

- 5c5cafe: Preserve INSERT XCLIP (`userData.spatialClip`) when the headless HTML exporter splits multi-layer block references into per-layer fragments, matching the live viewer so offline HTML applies spatial filters. Also harden nested XCLIP display-boundary draws under block-line coalesce: standalone primitive hooks for real line entities, and `addChild` skips coalesced stand-ins so older data-model builds do not crash.
- fix: preserves INSERT XCLIP on headless HTML multi-layer fragments and hardens nested clip draws under block-line coalesce, and fixes PDF Zoom Smart so a denser far stray island no longer wins over the spatially larger site when count and weight disagree. Also frames Smart/Extents from painted draw-op bounds and bumps data-model / libredwg-converter to 1.16.21 / 3.16.21
- Updated dependencies [5c5cafe]
- Updated dependencies
  - @mlightcad/three-renderer@1.8.6
  - @mlightcad/cad-html-core@1.8.6

## 1.8.5

### Patch Changes

- c0eea5b: Add an opt-in `fontsMode: 'strict-offline'` to the headless HTML exporter. It requires `fontsDir`, never makes a remote font request, and throws `AcExHtmlFontError` listing the missing or unreadable fonts the drawing needs. The default behaviour is unchanged.
- feat: adds AutoCAD-compatible XCLIP, CLIP, and IMAGECLIP for block and image cropping, streams text after the open overlay with optional background loading, and exposes HTML host viewer and cursor controls. ViewCube hover matches AutoCAD’s face partitions, mesh-glyph batching stays stable on large drawings, and PDF Smart framing keeps XCLIP sheets and dominant clusters on page
- Updated dependencies [13187e9]
- Updated dependencies [309586f]
- Updated dependencies [95325b2]
- Updated dependencies [ea9cbf9]
- Updated dependencies [36b4140]
- Updated dependencies [272fb0d]
- Updated dependencies
- Updated dependencies [9d0bf5e]
  - @mlightcad/three-renderer@1.8.5
  - @mlightcad/cad-html-core@1.8.5

## 1.8.4

### Patch Changes

- feat: adds live viewer open lifecycle events with operationId correlation (documentRead, initialSceneReady, openFailed, openCancelled), queues overlapping opens, and fails fast on zero-sized canvases. Keeps MTEXT background masks readable under selection highlight, bumps data-model/libredwg/mtext stacks, and redesigns the editor demo landing with an options shell
- Updated dependencies [b2f171c]
- Updated dependencies
  - @mlightcad/three-renderer@1.8.4
  - @mlightcad/cad-html-core@1.8.4

## 1.8.3

### Patch Changes

- efa3d42: Add opt-in model-space 3D orbit and ViewCube navigation to exported HTML (`enable3DNavigation`, default off), with separate HTML mouse-binding settings and updated `-chtml` / CLI example scripts.
- d03900c: Speed up HTML export's text-heavy phase (`asyncDraw`).

  Batching no longer clones each leaf geometry before baking its transform: the
  positions are transformed while they are copied, into a scratch buffer
  (`AcTrBufferGeometryUtil.transformForAppend`), and for corrupt input still
  drop non-finite primitives. Buffer regrowth copies only the packed extent,
  and headless export opts into a 2x growth factor
  (`AcTrBatchedGroup.bufferGrowthFactor`) instead of the memory-minded 1.25x.

  On the MText side, repeated labels (block text under every INSERT, dimension
  values, grid bubbles) now reuse one cached layout: `MText` caches the
  anchored, placement-independent layout tree and only re-applies insertion
  point and rotation. Cached geometry is copied by default; hosts that only read
  it can opt into sharing. Output is byte-identical: on a 67k-entity drawing the
  encoded geometry chunks match exactly with the cache disabled.

  `asyncDraw` on the 问题五-2 test drawing drops from ~18 s to ~11 s, and on
  问题五-1 from ~10 s to ~5 s.

- feat: adds an Options dialog for display, selection, and mouse bindings, plus HTML host bridge lifecycle signals and opt-in 3D navigation in exports. Open-file progress can hide branding, locale picker choices are host-configurable, and Layout PDF plot/margins are fixed. Speeds up HTML export asyncDraw and PDF group removals, restores frustum culling in the offline HTML viewer, and hardens mesh-glyph picking and runtime plugin import packaging
- Updated dependencies [efa3d42]
- Updated dependencies [d03900c]
- Updated dependencies [3f1c1c0]
- Updated dependencies [d48d6ce]
- Updated dependencies [9736c9a]
- Updated dependencies
  - @mlightcad/cad-html-core@1.8.3
  - @mlightcad/three-renderer@1.8.3

## 1.8.2

### Patch Changes

- feat: adds AutoCAD-style ViewCube 3D navigation with compass overlay, UCS Z-axis when tilted, and smoother orbit/UCS interactions. Floating chrome is device-gated (shortcut toolbar on handhelds, ViewCube on desktop), with command-line, ribbon, and visibility commands plus per-viewer shortcut toolbars including the diff viewer. Speeds up ACEX HTML export encoding and adds ja/ko locales for the diff viewer.
- Updated dependencies [846e6cf]
- Updated dependencies
- Updated dependencies [ad2e577]
  - @mlightcad/cad-html-core@1.8.2
  - @mlightcad/three-renderer@1.8.2

## 1.8.1

### Patch Changes

- 14f74e8: Add SHADEMODE/VSCURRENT for mesh wireframe vs shaded drawing, paint hatch HPBACKGROUNDCOLOR in the viewer/PDF/HTML export, and retarget stale ByBlock MText glyphs to the canvas foreground.
- 9397d36: HTML export: split multi-layer INSERTs per source layer so nested geometry on Off/Frozen layers stays hidden, and frame the initial view on visible layers only.
- feat: adds SHADEMODE and VSCURRENT commands and paints hatch HPBACKGROUNDCOLOR in the viewer and in PDF/HTML exports, renders indexed triangle meshes, and splits exported INSERTs by layer so geometry on hidden layers stays hidden. Hatches no longer fill boundary paths AutoCAD treats as open, stale ByBlock MText glyphs follow the canvas foreground color, and UCS icon hit-testing plus zoom/pan are fixed.
- Updated dependencies [14f74e8]
- Updated dependencies [5d59256]
- Updated dependencies [9397d36]
- Updated dependencies
  - @mlightcad/three-renderer@1.8.1
  - @mlightcad/cad-html-core@1.8.1

## 1.8.0

### Minor Changes

- f599e38: Add an `exportEmptyLayouts` option (default `false`) to HTML and PDF export. Empty paper-space layouts that only contain AutoCAD's default `*Paper_Space` viewport are skipped unless the option is enabled; model space is always kept. Dialogs, `-chtml`/`-cpdf`, script `cad.file.saveHtml`/`savePdf`, and the CLI exporters expose the toggle.
- 05ce536: feat: completes PDF import with pdftext OCR, pdfhatch and pdfdim recovery plus review palettes, and adds Smart Blocks Search and Detect. New SCALE, LEADER/MLEADER, UCS, named-view and clipboard commands land alongside a shared LLM settings plugin, an SVG Open converter, the AI ribbon tab, and the simple UI folded into cad-simple-viewer.
- 0d92680: fix: makes published type declarations resolve under moduleResolution nodenext by emitting explicit .js import specifiers, keeps middle-button panning working while the PAN command is active, and upgrades realdwg-web to 1.15.30 to pick up the latest data-model and DWG conversion fixes.
- 39d0a82: feat: makes the Properties palette editable in Write mode, lets plugins register ribbon menus and palettes, and opens BDETECT with an options panel. Agent redraw adds evidence-tracked cad.redraw with pixel comparison plus a clearer busy and context meter. PDF import recognizes dimensions and exploded text via local PaddleOCR, honours image clips and hatch order, and HTML package zips include a drawing thumbnail. Also fixes elevated geometry clipping, block linework precision, and Model_Space placeholders while reading.
- 8ce90b5: feat: renames `@mlightcad/cad-viewer` to `@mlightcad/cad-editor`, adds headless PDF export with monochrome mode plus script savePdf/saveHtml APIs, and ships richer entity snapshots for drawing analysis. Agent settings move to a multi-provider model catalog with collapsible tool-call groups. Canvas typing starts commands with Space to confirm or repeat, and coordinate entry matches AutoCAD syntax. Public HTML/PDF core exports use AcExHtml/AcExPdf prefixes; hatch, wipeout, and PDF-export hangs are fixed
- feat: renames the published package to @mlightcad/cad-editor and delivers AutoCAD-style modify tools (TRIM, EXTEND, FILLET, CHAMFER, JOIN, MIRROR, EXPLODE, SCALE, arrays), HATCH parity, UCS/UCSICON, and an editable Properties palette. PDF import gains recover modes with dimension, hatch, block and exploded-text recognition (local PaddleOCR), Smart Blocks BSEARCH/BDETECT, shared LLM settings, and a plugin UI registry. Also opens SVG drawings, adds LEADER/MLEADER, and hardens PDF/HTML export framing and reading-mode display.

### Patch Changes

- 66328f6: fix: headless PDF/HTML export now omits non-plottable layers by default (matching cad-editor), so no-plot markup like `不打印` / `仪表确认层` no longer appears as misplaced geometry
- 9a09628: Pin the default font CDN to `cad-data@main`, bump `@mlightcad/mtext-renderer` to 0.13.10 (catalog refresh + preferred-type glyph fallback), and give headless PDF/HTML export the same stale-`fonts.json` revalidation and GitHub raw fallback as the browser viewer.
- cafbb8f: fix: keep frozen INSERT geometry exportable and toggleable like AutoCAD

  Freeze still hides the whole reference, but HTML/PDF export now converts and
  reparents nested fragments so frozen layers can start invisible and be toggled
  back on. Off INSERT layers keep converting nested on-layer geometry. Layer
  manager freeze/lock icons use AutoCAD-like blue/yellow colors.

- 67b0897: fix(html): include the drawing thumbnail as `preview.jpg` in multi-file package zips exported from the browser (Export to HTML dialog), matching `cad-html-exporter`
- 29d8375: feat: adds a lightweight `@mlightcad/cad-simple-viewer/file-open-panel` landing entry so demos can pick a drawing before loading the full viewer, and fuzzy layer-name search in the simple UI layer panel. PDF and HTML export now respect Off, Frozen, and no-plot layers; HTML keeps OLE/IMAGE layer toggles working after geometry release and skips baking selection overlays into the offline scene
- ea0c8b5: fix: keeps MTEXT background masks under their glyphs after INSERT compact by preserving original child order in the group compactor, and loads OrbitControls via an explicit .js import so ESM resolution does not break. Also upgrades mtext-renderer to 0.13.8 and mtext-input-box to 0.3.8
- d3ca80e: feat: adds drawDim\* script APIs for real dimensions, suggested-task prompts and a context-usage ring in the agent palette, and narrower entity queries so large drawings avoid script_timeout. Also frames the first Model visit from converted geometry when opening into a paper layout so ZOOM Original does not land on a blank view
- Updated dependencies [6551be6]
- Updated dependencies [2632f9e]
- Updated dependencies [206a3d2]
- Updated dependencies [2018b40]
- Updated dependencies [228004a]
- Updated dependencies [c3dcfa2]
- Updated dependencies [e4d1399]
- Updated dependencies [f8fac23]
- Updated dependencies [f599e38]
- Updated dependencies [8d904c1]
- Updated dependencies [8355362]
- Updated dependencies [8d904c1]
- Updated dependencies [85cfbfc]
- Updated dependencies [8355362]
- Updated dependencies [cfb4cc6]
- Updated dependencies [e27a600]
- Updated dependencies [5519a1e]
- Updated dependencies [9a09628]
- Updated dependencies [cafbb8f]
- Updated dependencies [f5b6152]
- Updated dependencies [7399150]
- Updated dependencies [67b0897]
- Updated dependencies [29d8375]
- Updated dependencies [f8fac23]
- Updated dependencies [1cf426f]
- Updated dependencies [17e4920]
- Updated dependencies [b340dd6]
- Updated dependencies [aeaed4c]
- Updated dependencies [c525fa8]
- Updated dependencies [43c3a93]
- Updated dependencies [84f82ff]
- Updated dependencies [05b2041]
- Updated dependencies [29d8375]
- Updated dependencies [ea0c8b5]
- Updated dependencies [d3ca80e]
- Updated dependencies [05ce536]
- Updated dependencies [0d92680]
- Updated dependencies [39d0a82]
- Updated dependencies [8ce90b5]
- Updated dependencies
- Updated dependencies [17e4920]
- Updated dependencies [b4306a7]
  - @mlightcad/three-renderer@1.8.0
  - @mlightcad/cad-html-core@1.8.0

## 1.8.0-preview.6

### Minor Changes

- feat: makes the Properties palette editable in Write mode, lets plugins register ribbon menus and palettes, and opens BDETECT with an options panel. Agent redraw adds evidence-tracked cad.redraw with pixel comparison plus a clearer busy and context meter. PDF import recognizes dimensions and exploded text via local PaddleOCR, honours image clips and hatch order, and HTML package zips include a drawing thumbnail. Also fixes elevated geometry clipping, block linework precision, and Model_Space placeholders while reading.

### Patch Changes

- 9a09628: Pin the default font CDN to `cad-data@main`, bump `@mlightcad/mtext-renderer` to 0.13.10 (catalog refresh + preferred-type glyph fallback), and give headless PDF/HTML export the same stale-`fonts.json` revalidation and GitHub raw fallback as the browser viewer.
- 67b0897: fix(html): include the drawing thumbnail as `preview.jpg` in multi-file package zips exported from the browser (Export to HTML dialog), matching `cad-html-exporter`
- Updated dependencies [206a3d2]
- Updated dependencies [e4d1399]
- Updated dependencies [9a09628]
- Updated dependencies [67b0897]
- Updated dependencies [43c3a93]
- Updated dependencies
  - @mlightcad/three-renderer@1.8.0-preview.6
  - @mlightcad/cad-html-core@1.8.0-preview.6

## 1.8.0-preview.5

### Minor Changes

- fix: makes published type declarations resolve under moduleResolution nodenext by emitting explicit .js import specifiers, keeps middle-button panning working while the PAN command is active, and upgrades realdwg-web to 1.15.30 to pick up the latest data-model and DWG conversion fixes.

### Patch Changes

- Updated dependencies
  - @mlightcad/cad-html-core@1.8.0-preview.5
  - @mlightcad/three-renderer@1.8.0-preview.5

## 1.8.0-preview.4

### Minor Changes

- f599e38: Add an `exportEmptyLayouts` option (default `false`) to HTML and PDF export. Empty paper-space layouts that only contain AutoCAD's default `*Paper_Space` viewport are skipped unless the option is enabled; model space is always kept. Dialogs, `-chtml`/`-cpdf`, script `cad.file.saveHtml`/`savePdf`, and the CLI exporters expose the toggle.
- feat: completes PDF import with pdftext OCR, pdfhatch and pdfdim recovery plus review palettes, and adds Smart Blocks Search and Detect. New SCALE, LEADER/MLEADER, UCS, named-view and clipboard commands land alongside a shared LLM settings plugin, an SVG Open converter, the AI ribbon tab, and the simple UI folded into cad-simple-viewer.

### Patch Changes

- cafbb8f: fix: keep frozen INSERT geometry exportable and toggleable like AutoCAD

  Freeze still hides the whole reference, but HTML/PDF export now converts and
  reparents nested fragments so frozen layers can start invisible and be toggled
  back on. Off INSERT layers keep converting nested on-layer geometry. Layer
  manager freeze/lock icons use AutoCAD-like blue/yellow colors.

- Updated dependencies [2632f9e]
- Updated dependencies [2018b40]
- Updated dependencies [228004a]
- Updated dependencies [c3dcfa2]
- Updated dependencies [f599e38]
- Updated dependencies [cafbb8f]
- Updated dependencies [1cf426f]
- Updated dependencies [17e4920]
- Updated dependencies [b340dd6]
- Updated dependencies [84f82ff]
- Updated dependencies [05b2041]
- Updated dependencies
- Updated dependencies [17e4920]
- Updated dependencies [b4306a7]
  - @mlightcad/three-renderer@1.8.0-preview.4
  - @mlightcad/cad-html-core@1.8.0-preview.4

## 1.8.0-preview.3

### Patch Changes

- feat: adds drawDim\* script APIs for real dimensions, suggested-task prompts and a context-usage ring in the agent palette, and narrower entity queries so large drawings avoid script_timeout. Also frames the first Model visit from converted geometry when opening into a paper layout so ZOOM Original does not land on a blank view
- Updated dependencies
  - @mlightcad/cad-html-core@1.8.0-preview.3
  - @mlightcad/three-renderer@1.8.0-preview.3

## 1.8.0-preview.2

### Patch Changes

- fix: keeps MTEXT background masks under their glyphs after INSERT compact by preserving original child order in the group compactor, and loads OrbitControls via an explicit .js import so ESM resolution does not break. Also upgrades mtext-renderer to 0.13.8 and mtext-input-box to 0.3.8
- Updated dependencies [aeaed4c]
- Updated dependencies
  - @mlightcad/three-renderer@1.8.0-preview.2
  - @mlightcad/cad-html-core@1.8.0-preview.2

## 1.8.0-preview.1

### Patch Changes

- 66328f6: fix: headless PDF/HTML export now omits non-plottable layers by default (matching cad-editor), so no-plot markup like `不打印` / `仪表确认层` no longer appears as misplaced geometry
- feat: adds a lightweight `@mlightcad/cad-simple-viewer/file-open-panel` landing entry so demos can pick a drawing before loading the full viewer, and fuzzy layer-name search in the simple UI layer panel. PDF and HTML export now respect Off, Frozen, and no-plot layers; HTML keeps OLE/IMAGE layer toggles working after geometry release and skips baking selection overlays into the offline scene
- Updated dependencies [7399150]
- Updated dependencies
- Updated dependencies
  - @mlightcad/cad-html-core@1.8.0-preview.1
  - @mlightcad/three-renderer@1.8.0-preview.1

## 1.8.0-preview.0

### Minor Changes

- feat: renames `@mlightcad/cad-viewer` to `@mlightcad/cad-editor`, adds headless PDF export with monochrome mode plus script savePdf/saveHtml APIs, and ships richer entity snapshots for drawing analysis. Agent settings move to a multi-provider model catalog with collapsible tool-call groups. Canvas typing starts commands with Space to confirm or repeat, and coordinate entry matches AutoCAD syntax. Public HTML/PDF core exports use AcExHtml/AcExPdf prefixes; hatch, wipeout, and PDF-export hangs are fixed

### Patch Changes

- Updated dependencies [6551be6]
- Updated dependencies [f5b6152]
- Updated dependencies [c525fa8]
- Updated dependencies
  - @mlightcad/three-renderer@1.8.0-preview.0
  - @mlightcad/cad-html-core@1.8.0-preview.0

## 1.7.8

### Patch Changes

- feat: adds dimension drawing commands with an annotation scale selector, rebuilds the Dimension Style Manager with AutoCAD-style tabs, and moves the ribbon dimension tools into the Annotation dropdown. Adds a script-first MCP server with headed/idle session control and `cad.file.saveDxf`, and splits the script runtime into `@mlightcad/cad-script-core`. Fixes repeated redo and redone-entity rendering, box selection through paper-space viewports, offline HTML layout framing, coordinate-bubble drift, embedded raster images, ACI-7 block colours on layer 0, and large-coordinate glyph precision.
- Updated dependencies [05fdcf3]
- Updated dependencies
  - @mlightcad/three-renderer@1.7.8
  - @mlightcad/cad-html-core@1.7.8

## 1.7.8-preview.6

### Patch Changes

- fix: box selection in paper-space viewports now reaches model entities, offline HTML exports frame every layout with its own export-time extents, and the coordinate bubble stays anchored to its point while zooming. Explicit ACI-7 block colours on layer 0 keep their colour instead of inheriting the INSERT layer, and the layer-material cache no longer leaks ByLayer provenance between entities.
- Updated dependencies [4e7ed11]
- Updated dependencies [9220b20]
- Updated dependencies [42351f3]
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.8-preview.6
  - @mlightcad/three-renderer@1.7.8-preview.6

## 1.7.8-preview.5

### Patch Changes

- 1020d4d: fix: leader entities now expose their properties in the properties palette with localized labels, and TrueType text glyphs are parented to the layout that owns them, so model-space text no longer disappears inside paper-space viewports or headless HTML exports. Dependencies move to data-model 1.15.19 and libredwg-converter 3.15.19.
- Updated dependencies [1020d4d]
  - @mlightcad/cad-html-core@1.7.8-preview.5
  - @mlightcad/three-renderer@1.7.8-preview.5

## 1.7.8-preview.4

### Patch Changes

- fix: headless HTML export now embeds raster and OLE images. Node has no canvas, so IMAGE and OLE textures were omitted from offline HTML. The exporter decodes PNG, JPEG, and BMP and writes those pixels back into the snapshot as PNG, so pictures in paper drawings survive a headless export.
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.8-preview.4
  - @mlightcad/three-renderer@1.7.8-preview.4

## 1.7.8-preview.3

### Patch Changes

- fix: HTML export now includes instanced block geometry from a hidden model layout, so paper viewports keep walls, fills, and borders. ACI color 7 is remapped onto the selected canvas background, and gradient hatch endpoints flip when the offline viewer changes that background. This preview also upgrades realdwg-web to 1.15.18.
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.8-preview.3
  - @mlightcad/three-renderer@1.7.8-preview.3

## 1.7.8-preview.2

### Patch Changes

- feat: adds dimension drawing commands and annotation scale UI, rebuilds the Dimension Style Manager tabs to follow AutoCAD layouts for lines, symbols, text, fit, units, and tolerances, and moves the ribbon dimension commands into the Annotation panel dropdown. Undo/redo is fixed so repeated redo steps work and redone entities reappear, and the proprietary parser document now describes pricing as a one-time payment with an annual license fee.
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.8-preview.2
  - @mlightcad/three-renderer@1.7.8-preview.2

## 1.7.8-preview.1

### Patch Changes

- fix: include the Node-safe cad-agent-core script-api Vite bundle in the Nx CI build so npm packages ship dist/cad-agent-core-script-api.js. Without it, @mlightcad/cad-mcp-server failed to resolve @mlightcad/cad-agent-core/script-api after install because the project build only ran the main lib Vite step and skipped vite.script-api.config.ts
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.8-preview.1
  - @mlightcad/three-renderer@1.7.8-preview.1

## 1.7.8-preview.0

### Patch Changes

- feat: adds a script-first cad-mcp-server for third-party agents, batches TrueType mesh glyphs with harder MTEXT editing, keeps INSERT block TEXT when PDF glyphs settle late, and updates the demo gallery landing page plus plugin documentation
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.8-preview.0
  - @mlightcad/three-renderer@1.7.8-preview.0

## 1.7.7

### Patch Changes

- feat: adds Node HTML export with thumbnails and complex linetype SVG previews, plus a script-first CAD agent with measure APIs, searchable built-in scripts, and a Vue-free script console. Fixes layout framing via openViewMode, locked-layer edits, INSERT highlight/pan stability, agent tool streaming, and MTEXT ribbon hangs in production. Externalizes data-model in the HTML exporter Node build, pins @mlightcad packages to exact releases, and upgrades data-model/libredwg-converter and three.js rendering deps
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.7
  - @mlightcad/three-renderer@1.7.7

## 1.7.7-preview.1

### Patch Changes

- fix: stops the MTEXT ribbon from hanging in production builds and externalizes data-model in the HTML exporter Node build so Node consumers resolve correctly. Pins @mlightcad package versions to exact releases for reproducible installs, and adds a development guide for contributors
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.7-preview.1
  - @mlightcad/three-renderer@1.7.7-preview.1

## 1.7.7-preview.0

### Patch Changes

- feat: adds Node HTML export with thumbnails and complex linetype SVG previews, plus a script-first CAD agent with measure APIs, searchable built-in scripts, and a Vue-free script console. Fixes layout framing via openViewMode, locked-layer edits, INSERT highlight/pan stability, and agent tool streaming. Also upgrades data-model/libredwg-converter and three.js rendering deps
- Updated dependencies
  - @mlightcad/cad-html-core@1.7.7-preview.0
  - @mlightcad/three-renderer@1.7.7-preview.0
