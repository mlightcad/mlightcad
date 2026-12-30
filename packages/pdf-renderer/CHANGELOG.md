# @mlightcad/pdf-renderer

## 1.9.1

### Patch Changes

- 856d70c: Stop multiplying the linetype scale of every entity by the drawing's `CELTSCALE` on screen and in PDF and SVG export. `CELTSCALE` is only the default for new entities; existing ones carry their own linetype scale. The `celtscale` option of `pdf-renderer` now defaults to 1. Headless HTML export (`cad-html-exporter`) now applies the drawing's `LTSCALE`, like the viewer and the other exports.
- 955e5bd: Keep dashes and gaps apart in PDF and SVG export when the lengths of a linetype do not simply alternate. A pattern with an odd number of lengths, two dashes or two gaps in a row, or a gap first was exported with dashes and gaps swapped or split. In SVG this includes linetypes with text or shapes such as `GAS_LINE` and `FENCELINE1`. Lines whose linetype has only gaps are invisible in the viewer and are no longer exported.
- e7e44e1: PDF export gains `paperSpaceArea` (`layout` / `extents`) and `orientation` (`default` / `landscape` / `portrait`) in the `cpdf` dialog, `-cpdf`, the headless exporter and `cad.file.savePdf`; the defaults keep the current output. The `cpdf` dialog is now a compact two-column form with explanations in tooltips. `-cpdf` asks two more questions at the end, so existing scripts must add two answers or empty lines after the color mode.
- dd6a3a6: PDF exports now paint ByLayer text and geometry on layer 0 inside blocks with the color of the layer of the enclosing block reference.
- 058750c: Keep the layers of an exported PDF apart when a layer name is a number. Layer `0` shared a resource name with the first layer whose name has a space or another special character, so hiding one of them in the PDF also hid the other, and a frozen layer could take the content of layer `0` with it. PDF export also treats layer names that differ only in case or surrounding whitespace as the same layer, as AutoCAD does, and uses short resource names for long layer names.
- e7e44e1: Plot paper-space PDF pages to the layout sheet instead of the entity extents, whatever the page setup's plot area is. The viewer's paper background and PDF export now share `acdbResolveLayoutSheet` from `@mlightcad/data-model`, which places the sheet like AutoCAD: offset by the printable margins and plot offset, and sized by the plot scale. PDF pages apply the same plot scale.
- a90fa62: Apply the XCLIP boundary and the annotation scale of a block reference only to that reference in PDF export. They were applied to every reference of the same block.
- feat: adds AutoCAD-style paper backgrounds, SORTENTSTABLE draw order across the viewer and exports, and PDF plotting options for layout area, orientation, and PLOTOFFSET. Fixes complex linetypes, nested block colors, masked MTEXT, and picking on hidden layers, and makes raster exports match the screen
- fe38675: Align entity draw order with AutoCAD `SORTENTSTABLE` across the live viewer and HTML, SVG, and PDF export:
  - Remove the hardcoded `ACTR_HATCH_TIER_Z` (`-50`) hatch tier and traverse model space, paper space, and blocks with `AcDbBlockTableRecord.newDrawOrderIterator()` (`SORTENTSTABLE` / `$SORTENTS`).
  - Honor `HPDRAWORDER` (default `3`, behind boundary) in `HATCH` with in-place GPU draw-order key updates (`AcEdBaseView.syncBlockDrawOrder`), and preserve original stroke draw order in `pdfhatch`.
  - Interleave paper-space `VIEWPORT` model content and borders at each viewport's exact paper-space draw-order slot in PDF export.

## 1.9.0

### Minor Changes

- feat: adds AutoCAD-compatible Block Editor (BEDIT) and BLOCK definition, a browser-only CAD Flow AI workflow showcase, and 3DORBIT with configurable drag-zoom and touch navigation. ACEX snapshots v5–v7 batch true-color solids, preserve mesh opacity, and carry draw-order depth keys so hatches stay on their boundaries. Paper viewports, PDF layout/memory, lineweights, and POINTCLOUD entities also improve across live view and HTML/PDF export

### Patch Changes

- 3851903: Preserve translucent SOLID / hatch mesh opacity in ACEX snapshot v6 (`F_MESH_OPACITY`), skip fully transparent IMAGE frame placeholders on HTML export, and omit clear pick-only fills from PDF so missing IMAGE frames no longer paint opaque rectangles. ACEC geometry splits now keep opacity, vertex colours, and foreground flags.
- ab2390f: Keep coplanar hatches on their boundaries in tilted views by applying draw order as a depth key instead of a Z offset. ACEX snapshot v7 carries per-vertex `drawOrderKeys` so the offline HTML viewer applies the same depth shift (v6 files still open), and the orbit camera leaves room for it. Entities that commit after an async draw keep their database order against direct-append entities in the live viewer and the headless HTML exporter. PDF export keeps a hatched INSERT on its own draw-order slot while viewports paint model roots in the same order as the model page.
- 8dd6b8b: Keep IMAGE path labels under later WIPEOUTs via per-entity draw-order Z bands (including mesh-glyph flush and ordered HTML-export commits), rename draw-order / direct-batch helpers to `actr*` prefixes, and accept JPEG as well as PNG when embedding converted OLE rasters in PDF.
- 0203251: Shade field-backed TEXT and ATTRIB values with AutoCAD's gray field background, so title-block attributes such as FILENAME and DATE show their gray fill with the value text still readable — in the viewer, in HTML export (where the fill used to cover the text) and in PDF export (where it was missing).
- 9264d44: Fix AutoCAD zero-length linetype dots (DOT/DIVIDE) so they no longer inflate the dash period, share an instance camera-zoom uniform for line-pattern LOD after batch clone, and expose MTEXT `extentsHeight` in the property palette and script geometry.
- 81f9cd0: Resolve ByLayer lineweights from the layer table for LWDISPLAY so entities on layers with absolute millimetre weights (for example colorwh Viewports) show fat strokes instead of staying 1px hairlines. Keep rectangular viewport borders as AutoCAD device hairlines so they do not pick up the Viewports layer weight.
- fc90cd0: Prefer an explicit PDF fitBox (Display / headless window) over Model-tab page-setup paper so landscape windows are not clipped to a portrait sheet.
- b1207f8: Reduce PDF export memory usage on large drawings:
  - Font names that resolve to the same font program now share one decoded copy, one fontkit parse and one embedded PDF font instead of keeping a multi-MB CJK face resident (and embedded) once per alias.
  - Stroke, fill and gradient draw ops store 2D coordinates as flat `[x0, y0, ...]` number arrays instead of `{ x, y }` object arrays, avoiding millions of boxed point objects and per-point matrix transform allocations during rendering and page painting.

- 83cdb6b: Plot PDF layout pages to the full paper sheet, using layout limits as the sheet origin when they match the page setup. Titles drawn near the edge stay visible, and layouts whose paper is offset from (0,0) stay centered like AutoCAD PDF export.
- 2b839a0: Exclude RAY/XLINE ±1e6 display stubs from Zoom Smart, HTML fitExtents, and PDF Smart/Extents framing so infinite construction lines no longer dominate the page.

## 1.8.8

### Patch Changes

- feat: adds HTML host orbit camera positioning with world-to-clip reporting, and fixes the inline MTEXT/TEXT editor so layout matches the drawing (line spacing, widthFactor, annotative alignment, no spurious wrap). Sibling TABLE/INSERT text stays visible when one glyph rebuilds, and MCP keeps the opened drawing across headed/headless visible switches

## 1.8.7

### Patch Changes

- feat: extends the HTML host bridge with 2D camera controls (set-camera, pan, fit-bounds), opt-in camera reporting with world-to-CSS transforms, and zoom-at for anchoring zoom on a CSS pixel. Also improves the MCP server setup guide and tool auto-triggering

## 1.8.6

### Patch Changes

- 7cd7830: Fix PDF model-space Smart framing choosing a dense far stray island by drawable count (问题二). When count and weight disagree, prefer the spatially larger side unless that side is giant-dominated (≤2 boxes or one box owns ≥85% of its weight), and recompute the peel median from the current candidates so a tiny-island median cannot shred the real site afterward.
- 411b89a: Frame PDF model-space Smart/Extents from painted draw-op world bounds (like canvas Zoom Extents batch geometry) instead of maintained entity AABBs that INSERT matrix leftovers can inflate to multi-km (问题四 corner-shrink). Keep Zoom Smart preprocess, nearby absorb, and 2% fit slack for page margin. On Smart only, drop leaf candidates whose centers fall inside a keep-interior XCLIP window so multi-sheet xrefs (1F平面图\_t3) are not peeled down to a title-block sidebar.
- fix: preserves INSERT XCLIP on headless HTML multi-layer fragments and hardens nested clip draws under block-line coalesce, and fixes PDF Zoom Smart so a denser far stray island no longer wins over the spatially larger site when count and weight disagree. Also frames Smart/Extents from painted draw-op bounds and bumps data-model / libredwg-converter to 1.16.21 / 3.16.21

## 1.8.5

### Patch Changes

- 5fb42a1: Fix PDF model-space Smart framing framing the whole Extents union. The dominant cluster is now chosen by drawable-subtree count (weight only breaks a tie), so a few giant INSERTs such as site-wide axis grids can no longer outvote tens of thousands of real drawables, and a tiny far stray group is peeled even when sparse bridged candidates keep the raw gap below the 20%-of-span gate. Smart pages that used to match Extents now frame the actual drawing.
- 272fb0d: Fix PDF framing for XCLIP’d multi-sheet drawings: shrink INSERT page fit to the keep-interior clip window, keep Zoom Smart on clipped roots (not leaf clusters), and use PDF drawable Smart/Extents instead of the canvas fitBox so neighboring sheets stay on the page. Async IMAGE boxes rebase through the entity CTM so they do not inflate model-space framing.
- feat: adds AutoCAD-compatible XCLIP, CLIP, and IMAGECLIP for block and image cropping, streams text after the open overlay with optional background loading, and exposes HTML host viewer and cursor controls. ViewCube hover matches AutoCAD’s face partitions, mesh-glyph batching stays stable on large drawings, and PDF Smart framing keeps XCLIP sheets and dominant clusters on page
- 9d0bf5e: Add AutoCAD-compatible XCLIP for block references / xrefs: new boundary (rectangular, polygonal, select polyline, invert), ON/OFF/Delete/Polyline/Clipdepth prompts, WebGL spatial clipping (material planes + CPU truncation for fills/lines), and matching PDF path clipping. Bumps `@mlightcad/data-model` / `@mlightcad/libredwg-converter` to 1.16.18 / 3.16.18 for `AcDbSpatialFilter` support.

## 1.8.4

### Patch Changes

- feat: adds live viewer open lifecycle events with operationId correlation (documentRead, initialSceneReady, openFailed, openCancelled), queues overlapping opens, and fails fast on zero-sized canvases. Keeps MTEXT background masks readable under selection highlight, bumps data-model/libredwg/mtext stacks, and redesigns the editor demo landing with an options shell

## 1.8.3

### Patch Changes

- 9b30a51: Fix Layout PDF export for inch paper units so millimetre plot margins convert with points-per-mm instead of the inch drawing scale.
- b582b41: Speed up PDF export on drawings with many INSERTs by skipping the drawable accumulator during collect passes and replacing O(n·m) group removals with an O(n) pass.
- feat: adds an Options dialog for display, selection, and mouse bindings, plus HTML host bridge lifecycle signals and opt-in 3D navigation in exports. Open-file progress can hide branding, locale picker choices are host-configurable, and Layout PDF plot/margins are fixed. Speeds up HTML export asyncDraw and PDF group removals, restores frustum culling in the offline HTML viewer, and hardens mesh-glyph picking and runtime plugin import packaging

## 1.8.2

### Patch Changes

- feat: adds AutoCAD-style ViewCube 3D navigation with compass overlay, UCS Z-axis when tilted, and smoother orbit/UCS interactions. Floating chrome is device-gated (shortcut toolbar on handhelds, ViewCube on desktop), with command-line, ribbon, and visibility commands plus per-viewer shortcut toolbars including the diff viewer. Speeds up ACEX HTML export encoding and adds ja/ko locales for the diff viewer.

## 1.8.1

### Patch Changes

- 14f74e8: Add SHADEMODE/VSCURRENT for mesh wireframe vs shaded drawing, paint hatch HPBACKGROUNDCOLOR in the viewer/PDF/HTML export, and retarget stale ByBlock MText glyphs to the canvas foreground.
- feat: adds SHADEMODE and VSCURRENT commands and paints hatch HPBACKGROUNDCOLOR in the viewer and in PDF/HTML exports, renders indexed triangle meshes, and splits exported INSERTs by layer so geometry on hidden layers stays hidden. Hatches no longer fill boundary paths AutoCAD treats as open, stale ByBlock MText glyphs follow the canvas foreground color, and UCS icon hit-testing plus zoom/pan are fixed.

## 1.8.0

### Minor Changes

- f599e38: Add an `exportEmptyLayouts` option (default `false`) to HTML and PDF export. Empty paper-space layouts that only contain AutoCAD's default `*Paper_Space` viewport are skipped unless the option is enabled; model space is always kept. Dialogs, `-chtml`/`-cpdf`, script `cad.file.saveHtml`/`savePdf`, and the CLI exporters expose the toggle.
- c525fa8: feat: headless PDF exporter and a monochrome PDF color mode

  PDF export logic moved into the new `@mlightcad/cad-pdf-core` package (option
  model, glyph provider, database → PDF pipeline), which does not depend on
  `cad-simple-viewer` or the DOM. `@mlightcad/cad-pdf-plugin` now builds on it,
  and the new `@mlightcad/cad-pdf-exporter` uses it to export DXF/DWG to PDF in
  Node without a browser (`exportFileToPdf`, `convertDatabaseToPdf`), mirroring
  `cad-html-core` / `cad-html-exporter`.

  PDF export gains a `colorMode` option: `color` (default, unchanged output) or
  `monochrome` — white paper with black linework and text, and solid/gradient
  fills in grey by luminance so linework on top of them stays readable.
  Wipeouts still mask in white. The option is available in the `cpdf` dialog,
  as a new last `-cpdf` prompt (`Color` / `Monochrome`, default `Color`), in
  `pdf-renderer` (`AcPdfExportOptions.colorMode`) and in the exporter
  (`--color-mode`). The CLI ships `export-pdf-monochrome.scr` and
  `batch-export-pdf.mjs`; existing `-cpdf` scripts should add a `Color` or empty
  line after the text-mode answer.

- 05ce536: feat: completes PDF import with pdftext OCR, pdfhatch and pdfdim recovery plus review palettes, and adds Smart Blocks Search and Detect. New SCALE, LEADER/MLEADER, UCS, named-view and clipboard commands land alongside a shared LLM settings plugin, an SVG Open converter, the AI ribbon tab, and the simple UI folded into cad-simple-viewer.
- 0d92680: fix: makes published type declarations resolve under moduleResolution nodenext by emitting explicit .js import specifiers, keeps middle-button panning working while the PAN command is active, and upgrades realdwg-web to 1.15.30 to pick up the latest data-model and DWG conversion fixes.
- 39d0a82: feat: makes the Properties palette editable in Write mode, lets plugins register ribbon menus and palettes, and opens BDETECT with an options panel. Agent redraw adds evidence-tracked cad.redraw with pixel comparison plus a clearer busy and context meter. PDF import recognizes dimensions and exploded text via local PaddleOCR, honours image clips and hatch order, and HTML package zips include a drawing thumbnail. Also fixes elevated geometry clipping, block linework precision, and Model_Space placeholders while reading.
- 8ce90b5: feat: renames `@mlightcad/cad-viewer` to `@mlightcad/cad-editor`, adds headless PDF export with monochrome mode plus script savePdf/saveHtml APIs, and ships richer entity snapshots for drawing analysis. Agent settings move to a multi-provider model catalog with collapsible tool-call groups. Canvas typing starts commands with Space to confirm or repeat, and coordinate entry matches AutoCAD syntax. Public HTML/PDF core exports use AcExHtml/AcExPdf prefixes; hatch, wipeout, and PDF-export hangs are fixed
- feat: renames the published package to @mlightcad/cad-editor and delivers AutoCAD-style modify tools (TRIM, EXTEND, FILLET, CHAMFER, JOIN, MIRROR, EXPLODE, SCALE, arrays), HATCH parity, UCS/UCSICON, and an editable Properties palette. PDF import gains recover modes with dimension, hatch, block and exploded-text recognition (local PaddleOCR), Smart Blocks BSEARCH/BDETECT, shared LLM settings, and a plugin UI registry. Also opens SVG drawings, adds LEADER/MLEADER, and hardens PDF/HTML export framing and reading-mode display.

### Patch Changes

- 85cfbfc: Keep ~1:1 paper-default viewport detection on the tight position window so real model viewports whose viewCenter lands inside the paper box are not skipped (r14-frozen Layout1); only zoomed paper views use the wider title-block pan tolerance.
- 96bda0d: Speed up PDF export on drawings with complex linetypes by caching TEXT/SHAPE glyphs and converging collect after one warm-up pass instead of burning the full deferred-pass budget.
- 663829e: fix: PDF export page framing ignores absurd and oversized INSERT AABBs so paper sheets and survey geometry fill the page instead of shrinking to a corner speck
- 8bfe54b: Fix dashed hatch patterns (e.g. hexagon/HONEY) exported to PDF: dashes are now anchored to the pattern base point instead of to where each line enters the boundary, and zero-length dots no longer stretch the dash period.
- 8355362: Fix PDF paper-space framing that collapsed onto a title-block stamp: size-weight extent clustering, skip zero-size TEXT points, keep INSERT parent boxes, and treat paper defaults panned within the viewport rectangle as non-model viewports.
- cafbb8f: fix: keep frozen INSERT geometry exportable and toggleable like AutoCAD

  Freeze still hides the whole reference, but HTML/PDF export now converts and
  reparents nested fragments so frozen layers can start invisible and be toggled
  back on. Off INSERT layers keep converting nested on-layer geometry. Layer
  manager freeze/lock icons use AutoCAD-like blue/yellow colors.

- 66328f6: fix: PDF export now omits entities on Off/Frozen layers (INSERT-on-Off still plots nested geometry on other layers), matching AutoCAD plot and the canvas viewer
- c525fa8: fix: PDF export of drawings with wipeouts and many viewports no longer hangs

  Wipeouts are now always painted as a solid mask. `AcDbWipeout` does not set
  a fill type, so the PDF renderer tessellated the pattern of the last hatch
  drawn across each wipeout (hundreds of thousands of paper-white strokes per
  wipeout) and the on-screen renderer drew it with the hatch shader instead of
  masking.

  Paper-space viewports now skip model-space entities outside the region they
  show instead of painting all of model space and clipping it. Content streams
  are compressed at zlib level 6 instead of 9, which cut main-thread
  compression time about 5× for a 2% larger file.

  On a drawing with 30 layout viewports, export went from never finishing to
  about 1.5 minutes, with a 19 MB PDF.

- 47c83c2: Fix Hangul PDF text and frozen-viewport layer plotting

  Embed Hangul-capable TrueType faces without pdf-lib subsetting so Korean
  glyphs stay visible in Acrobat, and keep plotting model content through
  viewports whose border layer is Off/Frozen (AutoCAD frame-hide workflow).

- d7787ad: PDF export no longer drops hatch pattern lines whose offset points to the right of the line direction. AR-CONC and AR-SAND, and any mirrored hatch, lost about half their line families on export (`tessellateHatchPattern` counted no lines when the spacing was negative).

  Hatch recognition (`pdfimport` and `pdfhatch`):
  - **AR-CONC style patterns:** recognized even though their dot-only lines leave no strokes in the PDF, and their lines are placed one by one when no single translation fits all of them.
  - **Patterns spread over several rooms:** split into patches when the whole is too large to bound.
  - **Touching hatches of one pattern:** kept apart. Their strokes stop on the shared edge instead of crossing it, while axis lines drawn across one hatch still keep it whole.
  - **Face boundaries:** large faces holding only stray strokes are no longer pulled into a boundary.

- 29d8375: feat: adds a lightweight `@mlightcad/cad-simple-viewer/file-open-panel` landing entry so demos can pick a drawing before loading the full viewer, and fuzzy layer-name search in the simple UI layer panel. PDF and HTML export now respect Off, Frozen, and no-plot layers; HTML keeps OLE/IMAGE layer toggles working after geometry release and skips baking selection overlays into the offline scene
- ea0c8b5: fix: keeps MTEXT background masks under their glyphs after INSERT compact by preserving original child order in the group compactor, and loads OrbitControls via an explicit .js import so ESM resolution does not break. Also upgrades mtext-renderer to 0.13.8 and mtext-input-box to 0.3.8
- d3ca80e: feat: adds drawDim\* script APIs for real dimensions, suggested-task prompts and a context-usage ring in the agent palette, and narrower entity queries so large drawings avoid script_timeout. Also frames the first Model visit from converted geometry when opening into a paper layout so ZOOM Original does not land on a blank view

## 1.8.0-preview.6

### Minor Changes

- feat: makes the Properties palette editable in Write mode, lets plugins register ribbon menus and palettes, and opens BDETECT with an options panel. Agent redraw adds evidence-tracked cad.redraw with pixel comparison plus a clearer busy and context meter. PDF import recognizes dimensions and exploded text via local PaddleOCR, honours image clips and hatch order, and HTML package zips include a drawing thumbnail. Also fixes elevated geometry clipping, block linework precision, and Model_Space placeholders while reading.

## 1.8.0-preview.5

### Minor Changes

- fix: makes published type declarations resolve under moduleResolution nodenext by emitting explicit .js import specifiers, keeps middle-button panning working while the PAN command is active, and upgrades realdwg-web to 1.15.30 to pick up the latest data-model and DWG conversion fixes.

## 1.8.0-preview.4

### Minor Changes

- f599e38: Add an `exportEmptyLayouts` option (default `false`) to HTML and PDF export. Empty paper-space layouts that only contain AutoCAD's default `*Paper_Space` viewport are skipped unless the option is enabled; model space is always kept. Dialogs, `-chtml`/`-cpdf`, script `cad.file.saveHtml`/`savePdf`, and the CLI exporters expose the toggle.
- feat: completes PDF import with pdftext OCR, pdfhatch and pdfdim recovery plus review palettes, and adds Smart Blocks Search and Detect. New SCALE, LEADER/MLEADER, UCS, named-view and clipboard commands land alongside a shared LLM settings plugin, an SVG Open converter, the AI ribbon tab, and the simple UI folded into cad-simple-viewer.

### Patch Changes

- 8bfe54b: Fix dashed hatch patterns (e.g. hexagon/HONEY) exported to PDF: dashes are now anchored to the pattern base point instead of to where each line enters the boundary, and zero-length dots no longer stretch the dash period.
- cafbb8f: fix: keep frozen INSERT geometry exportable and toggleable like AutoCAD

  Freeze still hides the whole reference, but HTML/PDF export now converts and
  reparents nested fragments so frozen layers can start invisible and be toggled
  back on. Off INSERT layers keep converting nested on-layer geometry. Layer
  manager freeze/lock icons use AutoCAD-like blue/yellow colors.

- 47c83c2: Fix Hangul PDF text and frozen-viewport layer plotting

  Embed Hangul-capable TrueType faces without pdf-lib subsetting so Korean
  glyphs stay visible in Acrobat, and keep plotting model content through
  viewports whose border layer is Off/Frozen (AutoCAD frame-hide workflow).

- d7787ad: PDF export no longer drops hatch pattern lines whose offset points to the right of the line direction. AR-CONC and AR-SAND, and any mirrored hatch, lost about half their line families on export (`tessellateHatchPattern` counted no lines when the spacing was negative).

  Hatch recognition (`pdfimport` and `pdfhatch`):
  - **AR-CONC style patterns:** recognized even though their dot-only lines leave no strokes in the PDF, and their lines are placed one by one when no single translation fits all of them.
  - **Patterns spread over several rooms:** split into patches when the whole is too large to bound.
  - **Touching hatches of one pattern:** kept apart. Their strokes stop on the shared edge instead of crossing it, while axis lines drawn across one hatch still keep it whole.
  - **Face boundaries:** large faces holding only stray strokes are no longer pulled into a boundary.

## 1.8.0-preview.3

### Patch Changes

- feat: adds drawDim\* script APIs for real dimensions, suggested-task prompts and a context-usage ring in the agent palette, and narrower entity queries so large drawings avoid script_timeout. Also frames the first Model visit from converted geometry when opening into a paper layout so ZOOM Original does not land on a blank view

## 1.8.0-preview.2

### Patch Changes

- fix: keeps MTEXT background masks under their glyphs after INSERT compact by preserving original child order in the group compactor, and loads OrbitControls via an explicit .js import so ESM resolution does not break. Also upgrades mtext-renderer to 0.13.8 and mtext-input-box to 0.3.8

## 1.8.0-preview.1

### Patch Changes

- 66328f6: fix: PDF export now omits entities on Off/Frozen layers (INSERT-on-Off still plots nested geometry on other layers), matching AutoCAD plot and the canvas viewer
- feat: adds a lightweight `@mlightcad/cad-simple-viewer/file-open-panel` landing entry so demos can pick a drawing before loading the full viewer, and fuzzy layer-name search in the simple UI layer panel. PDF and HTML export now respect Off, Frozen, and no-plot layers; HTML keeps OLE/IMAGE layer toggles working after geometry release and skips baking selection overlays into the offline scene

## 1.8.0-preview.0

### Minor Changes

- c525fa8: feat: headless PDF exporter and a monochrome PDF color mode

  PDF export logic moved into the new `@mlightcad/cad-pdf-core` package (option
  model, glyph provider, database → PDF pipeline), which does not depend on
  `cad-simple-viewer` or the DOM. `@mlightcad/cad-pdf-plugin` now builds on it,
  and the new `@mlightcad/cad-pdf-exporter` uses it to export DXF/DWG to PDF in
  Node without a browser (`exportFileToPdf`, `convertDatabaseToPdf`), mirroring
  `cad-html-core` / `cad-html-exporter`.

  PDF export gains a `colorMode` option: `color` (default, unchanged output) or
  `monochrome` — white paper with black linework and text, and solid/gradient
  fills in grey by luminance so linework on top of them stays readable.
  Wipeouts still mask in white. The option is available in the `cpdf` dialog,
  as a new last `-cpdf` prompt (`Color` / `Monochrome`, default `Color`), in
  `pdf-renderer` (`AcPdfExportOptions.colorMode`) and in the exporter
  (`--color-mode`). The CLI ships `export-pdf-monochrome.scr` and
  `batch-export-pdf.mjs`; existing `-cpdf` scripts should add a `Color` or empty
  line after the text-mode answer.

- feat: renames `@mlightcad/cad-viewer` to `@mlightcad/cad-editor`, adds headless PDF export with monochrome mode plus script savePdf/saveHtml APIs, and ships richer entity snapshots for drawing analysis. Agent settings move to a multi-provider model catalog with collapsible tool-call groups. Canvas typing starts commands with Space to confirm or repeat, and coordinate entry matches AutoCAD syntax. Public HTML/PDF core exports use AcExHtml/AcExPdf prefixes; hatch, wipeout, and PDF-export hangs are fixed

### Patch Changes

- c525fa8: fix: PDF export of drawings with wipeouts and many viewports no longer hangs

  Wipeouts are now always painted as a solid mask. `AcDbWipeout` does not set
  a fill type, so the PDF renderer tessellated the pattern of the last hatch
  drawn across each wipeout (hundreds of thousands of paper-white strokes per
  wipeout) and the on-screen renderer drew it with the hatch shader instead of
  masking.

  Paper-space viewports now skip model-space entities outside the region they
  show instead of painting all of model space and clipping it. Content streams
  are compressed at zlib level 6 instead of 9, which cut main-thread
  compression time about 5× for a 2% larger file.

  On a drawing with 30 layout viewports, export went from never finishing to
  about 1.5 minutes, with a 19 MB PDF.

## 1.7.8

### Patch Changes

- feat: adds dimension drawing commands with an annotation scale selector, rebuilds the Dimension Style Manager with AutoCAD-style tabs, and moves the ribbon dimension tools into the Annotation dropdown. Adds a script-first MCP server with headed/idle session control and `cad.file.saveDxf`, and splits the script runtime into `@mlightcad/cad-script-core`. Fixes repeated redo and redone-entity rendering, box selection through paper-space viewports, offline HTML layout framing, coordinate-bubble drift, embedded raster images, ACI-7 block colours on layer 0, and large-coordinate glyph precision.

## 1.7.8-preview.6

### Patch Changes

- fix: box selection in paper-space viewports now reaches model entities, offline HTML exports frame every layout with its own export-time extents, and the coordinate bubble stays anchored to its point while zooming. Explicit ACI-7 block colours on layer 0 keep their colour instead of inheriting the INSERT layer, and the layer-material cache no longer leaks ByLayer provenance between entities.

## 1.7.8-preview.5

### Patch Changes

- 1020d4d: fix: leader entities now expose their properties in the properties palette with localized labels, and TrueType text glyphs are parented to the layout that owns them, so model-space text no longer disappears inside paper-space viewports or headless HTML exports. Dependencies move to data-model 1.15.19 and libredwg-converter 3.15.19.

## 1.7.8-preview.4

### Patch Changes

- fix: headless HTML export now embeds raster and OLE images. Node has no canvas, so IMAGE and OLE textures were omitted from offline HTML. The exporter decodes PNG, JPEG, and BMP and writes those pixels back into the snapshot as PNG, so pictures in paper drawings survive a headless export.

## 1.7.8-preview.3

### Patch Changes

- fix: HTML export now includes instanced block geometry from a hidden model layout, so paper viewports keep walls, fills, and borders. ACI color 7 is remapped onto the selected canvas background, and gradient hatch endpoints flip when the offline viewer changes that background. This preview also upgrades realdwg-web to 1.15.18.

## 1.7.8-preview.2

### Patch Changes

- feat: adds dimension drawing commands and annotation scale UI, rebuilds the Dimension Style Manager tabs to follow AutoCAD layouts for lines, symbols, text, fit, units, and tolerances, and moves the ribbon dimension commands into the Annotation panel dropdown. Undo/redo is fixed so repeated redo steps work and redone entities reappear, and the proprietary parser document now describes pricing as a one-time payment with an annual license fee.

## 1.7.8-preview.1

### Patch Changes

- fix: include the Node-safe cad-agent-core script-api Vite bundle in the Nx CI build so npm packages ship dist/cad-agent-core-script-api.js. Without it, @mlightcad/cad-mcp-server failed to resolve @mlightcad/cad-agent-core/script-api after install because the project build only ran the main lib Vite step and skipped vite.script-api.config.ts

## 1.7.8-preview.0

### Patch Changes

- feat: adds a script-first cad-mcp-server for third-party agents, batches TrueType mesh glyphs with harder MTEXT editing, keeps INSERT block TEXT when PDF glyphs settle late, and updates the demo gallery landing page plus plugin documentation

## 1.7.7

### Patch Changes

- feat: adds Node HTML export with thumbnails and complex linetype SVG previews, plus a script-first CAD agent with measure APIs, searchable built-in scripts, and a Vue-free script console. Fixes layout framing via openViewMode, locked-layer edits, INSERT highlight/pan stability, agent tool streaming, and MTEXT ribbon hangs in production. Externalizes data-model in the HTML exporter Node build, pins @mlightcad packages to exact releases, and upgrades data-model/libredwg-converter and three.js rendering deps

## 1.7.7-preview.1

### Patch Changes

- fix: stops the MTEXT ribbon from hanging in production builds and externalizes data-model in the HTML exporter Node build so Node consumers resolve correctly. Pins @mlightcad package versions to exact releases for reproducible installs, and adds a development guide for contributors

## 1.7.7-preview.0

### Patch Changes

- feat: adds Node HTML export with thumbnails and complex linetype SVG previews, plus a script-first CAD agent with measure APIs, searchable built-in scripts, and a Vue-free script console. Fixes layout framing via openViewMode, locked-layer edits, INSERT highlight/pan stability, and agent tool streaming. Also upgrades data-model/libredwg-converter and three.js rendering deps

## 1.7.6

### Patch Changes

- feat: ships whole-drawing FIND with one-click navigation, Quick Select by entity handle, and paper-space fixes for osnap, properties, VPLAYER-frozen layers, and annotative MTEXT viewport scales. INSERT rendering shares block geometry, hatch islands and pattern lines stay correct, and HTML export adds base85 snapshots plus optional gzip chunks. Also fixes shared-geometry reading-mode tint, viewer teardown, and linear-time MTEXT parsing

## 1.7.6-preview.0

### Patch Changes

- feat: ships whole-drawing FIND search across all layouts with one-click navigation and an explicit current-layout-only mode in both the Vue and simple-UI shells. Paper-space viewports now hide VPLAYER-frozen layers, INSERT rendering shares block geometry and defers spatial indexes for faster opens, and headless export skips duplicate converts on a headless GPU. Plus mobile-bridge and DWG/DXF foundations, hatch pattern transform and mtext \pxq fixes, and Changesets pre mode for npm preview prereleases

## 1.7.5

### Patch Changes

- feat: adds OneDrive and Google Drive data-source plugins, upgrades the data model, and falls back when the linetype shader is broken. Speeds headless HTML export open and package builds, fixes SVG INSERT cloning and finite-extents framing, and stops dual font parse plus worker-pool fan-out during open. Also hides landing-page viewer chrome, defaults MSAL redirect to the current path, isolates the file-open theme, and swallows missed-font worker rejections.

## 1.7.4

### Patch Changes

- feat: adds a radius measure tool and async smart extents with cache and busy overlay, and maps PDF optional content groups to CAD layers. Fixes cover wipeout paint order, drawable scene extents, stalled font open overlays, PDF MText colours and INSERT labels, inline ACI-7 MText, selection glow scaling, Fit-to-screen measure badges, multi-attribute edit, and a font CDN notice

## 1.7.3

### Patch Changes

- feat: brings smart extents and AutoCAD saved-view zoom to live viewer toolbars, and cuts open-time stalls by speeding INSERT indexing and font regeneration. Fallback fonts preload before the first glyph bake so text no longer flashes with missing glyphs, and docs link the proprietary DWG converter install guide to the wiki

## 1.7.2

### Patch Changes

- feat: draws complex TEXT and SHAPE linetypes as strokes and glyphs, renders closed wide polylines as offset rings, and adds HTML export smart extents plus AutoCAD saved-view zoom. The CLI gains a self-hosted base URL and open-view, no-plot, and circle-sides options. Dynamic blocks and arc-aligned text come with the data-model upgrade. Drawing open is faster with font preload and lighter line batches, and fixes cover raster and OLE textures, PDF PDMODE, and progressive open.

## 1.7.1

### Patch Changes

- feat: adds a native AcGi PDF renderer with direct vector export and lower-memory text modes, plus HTML export that embeds progressive ACEX chunks, multi-file ZIP packages, and leaner multi-layout switching. Shared toolbar and notification engines land across viewers, with reading mode, mobile session accessories, and parallel package downloads. Fixes cover font sync, hatch shaders, mirrored INSERTs, OLE2Frame embeds, selection, and PDSIZE/highlight/dashed-line rendering

## 1.7.0

### Minor Changes

- feat: adds a native AcGi PDF renderer that exports CAD databases to vector PDF without an SVG intermediate
