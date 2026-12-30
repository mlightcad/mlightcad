# @mlightcad/three-renderer

## 1.9.1

### Patch Changes

- cfdd45e: Give text on layer 0 inside a block the layer and the ByLayer color of the block reference, so it is switched off together with the rest of the block.
- 6f9628a: Give dashed lines of different colours their own material, so every dashed line of a layer no longer takes the colour of the first one.
- e7e44e1: Fix paper-space layouts with uninitialized extents so the first visit frames the sheet and pan/zoom stay usable.
- 91236ab: Draw the SHAPE symbols of complex linetypes (for example from `ltypeshp.shx`) when their shape file has not loaded yet. Headless PNG and HTML exports drew only the dashes of such lines, and the viewer drew the symbols only when the shape file happened to be loaded already. Shape files referenced by the drawing are now preloaded at open time in the viewer and in the HTML and PDF exporters.
- 6139d56: Keep the background mask of a selected or hovered MTEXT in its colour, as AutoCAD does, so only the text takes the highlight colour. A mask with a fill colour of its own used to take the highlight colour like the text, so the selected text turned into a solid box, and inside blocks the mask covered its text. Compare display leaves these masks alone too. Needs `@mlightcad/data-model` with `AcGiSubEntityTraits.isTextMask`.
- e473669: Draw MTEXT with a background mask at its own position inside blocks. The text was mistaken for a complex linetype symbol, so equal texts were all drawn at the position of the first one, and texts of nested blocks lost the transform of the nested insert. Equal cell texts of a table without a block had the same problem.
- f759280: Draw TEXT and SHAPE symbols of complex linetypes on their lines inside nested blocks. When drawing waited for fonts, the symbols lost the offset and rotation of the nested insert and floated away from their lines.
- 5cc5c97: Lines and fills on layer 0 of a nested block now take the color of the layer their INSERT is on, and the layer color of one INSERT no longer shows up in other INSERTs of the same block. With line weights shown, layer-0 lines of a block no longer disappear or turn into filled rectangles. Lines already drawn now keep a material that fits their geometry when the weight or linetype of their layer changes.
- fe38675: Interleave paper-space viewport model content with paper entities in AutoCAD draw order so later paper hatches, wipeouts, and title text cover the viewport in the live viewer and HTML export.
- 6cd89e0: Hide the measurement and markup labels of a drawing when another one is opened or activated, and show them again when switching back.
- b2ce50d: Stop hover, click and object snap from finding geometry on layers that are off or frozen, or frozen in the paper-space viewport under the cursor. A block reference is still found by its visible parts.
- 4a9d46f: Order 3D entity picks by the nearest rendered ray intersection instead of
  overlapping entity bounds. Keep 2D boolean hit-testing on the original
  early-exit path so selection is unchanged.
- df393eb: Make PNG, JPG and BMP exports look like the screen: colours are no longer darker, and lines keep their relative width in images larger than the canvas.
- feat: adds AutoCAD-style paper backgrounds, SORTENTSTABLE draw order across the viewer and exports, and PDF plotting options for layout area, orientation, and PLOTOFFSET. Fixes complex linetypes, nested block colors, masked MTEXT, and picking on hidden layers, and makes raster exports match the screen
- 9b2a2fc: Render identical SHAPE symbols of a complex linetype once per line, as TEXT labels already are. A line with a short pattern such as BATTING no longer renders thousands of equal symbols one by one. Symbols whose text styles differ only in the oblique angle are no longer drawn alike in blocks.
- fe38675: Align entity draw order with AutoCAD `SORTENTSTABLE` across the live viewer and HTML, SVG, and PDF export:
  - Remove the hardcoded `ACTR_HATCH_TIER_Z` (`-50`) hatch tier and traverse model space, paper space, and blocks with `AcDbBlockTableRecord.newDrawOrderIterator()` (`SORTENTSTABLE` / `$SORTENTS`).
  - Honor `HPDRAWORDER` (default `3`, behind boundary) in `HATCH` with in-place GPU draw-order key updates (`AcEdBaseView.syncBlockDrawOrder`), and preserve original stroke draw order in `pdfhatch`.
  - Interleave paper-space `VIEWPORT` model content and borders at each viewport's exact paper-space draw-order slot in PDF export.

## 1.9.0

### Minor Changes

- d8a2dcc: Batch true-color solids onto shared vertex-colour materials (ACEX snapshot v5), keep ACI-7 ink remappable when co-batched with absolute RGB, and add optional `fitBox` framing for HTML/PDF export.
- feat: adds AutoCAD-compatible Block Editor (BEDIT) and BLOCK definition, a browser-only CAD Flow AI workflow showcase, and 3DORBIT with configurable drag-zoom and touch navigation. ACEX snapshots v5–v7 batch true-color solids, preserve mesh opacity, and carry draw-order depth keys so hatches stay on their boundaries. Paper viewports, PDF layout/memory, lineweights, and POINTCLOUD entities also improve across live view and HTML/PDF export

### Patch Changes

- 9139554: Keep float32 vertex precision when a batch shares its buffer with extreme-coordinate geometry.

  A batch origin is set from the first geometry appended to it. An XLINE / RAY draws as a ±1,000,000-unit segment, so its bounding-box center became the origin for every entity sharing that material — including small arcs, ellipses and splines, which then quantized to a 0.03125-unit grid and rendered as coarse stair-stepped polylines (`makeall-plus.dwg` handles D0/D2/D6).

  `resolveBatchOriginMergeOffset` now bounds the allowed origin-to-geometry offset by the incoming geometry's own extent: at most `BATCH_ORIGIN_MERGE_OFFSET_EXTENT_RATIO` (8192) times the extent, floored at `BATCH_ORIGIN_MIN_MERGE_OFFSET` (1024) and capped at `RTE_REBASE_THRESHOLD`. That keeps the float32 quantization step near 1/1000 of the entity's own size, so a small curve next to a far-away outlier gets its own batch instead of losing precision. Large geometry still merges, so batch counts stay flat on normal drawings.

  Infinite construction geometry is also kept apart from finite geometry: a batch that contains an XLINE / RAY spans millions of units, so it can never be frustum-culled — and neither could anything packed beside it. Such batches now stay in their own container, while still sharing one batch with each other.

- ebf52f6: Preserve foreground vertex-color bindings when compacting shared fills.

  Group compact merges \*D dimension arrow SOLIDs onto the shared `vc_explicit` material and previously dropped geometry `vertexColorBinding`. With “show no-plot layers” on, Defpoints points make the block multi-layer so same-layer remap no longer rescues the arrows, and ACI-7 fills stayed absolute white on white paper. Compact now keys buckets by binding and restores it on the merged geometry so ACI-7 / explicit RGB siblings that share `vc_explicit` stay separate.

- ab2390f: Keep coplanar hatches on their boundaries in tilted views by applying draw order as a depth key instead of a Z offset. ACEX snapshot v7 carries per-vertex `drawOrderKeys` so the offline HTML viewer applies the same depth shift (v6 files still open), and the orbit camera leaves room for it. Entities that commit after an async draw keep their database order against direct-append entities in the live viewer and the headless HTML exporter. PDF export keeps a hatched INSERT on its own draw-order slot while viewports paint model roots in the same order as the model page.
- 60e9388: Fit the 2D camera depth band to packed draw-order Z even when a drawing contains corrupt ~1e83 vertices, and ignore those vertices in ZOOM Extents, so large drawings stay visible after entity Z stacking.
- 8dd6b8b: Keep IMAGE path labels under later WIPEOUTs via per-entity draw-order Z bands (including mesh-glyph flush and ordered HTML-export commits), rename draw-order / direct-batch helpers to `actr*` prefixes, and accept JPEG as well as PNG when embedding converted OLE rasters in PDF.
- 0203251: Shade field-backed TEXT and ATTRIB values with AutoCAD's gray field background, so title-block attributes such as FILENAME and DATE show their gray fill with the value text still readable — in the viewer, in HTML export (where the fill used to cover the text) and in PDF export (where it was missing).
- 4e38f41: Keep MTEXT canvas-coloured background masks at the drawing background under compare display so glyphs stay readable (same rule as selection/hover); wipeout-only fills still take the compare overlay tint.
- e939918: Upload rewritten ACI-7 vertex colours after a layout background change.

  Continuous ByLayer lines pack RGB in a colour buffer. Batching records GPU uploads with `addUpdateRange`; rewriting those colours on a paper-to-model switch only set `needsUpdate`, so three.js skipped the rewritten spans and left the paper-space black on the GPU. The lines then disappeared on the dark model canvas until a later full upload. Colour rewrites now record the changed span so the inverted foreground reaches the GPU immediately.

- 9264d44: Fix AutoCAD zero-length linetype dots (DOT/DIVIDE) so they no longer inflate the dash period, share an instance camera-zoom uniform for line-pattern LOD after batch clone, and expose MTEXT `extentsHeight` in the property palette and script geometry.
- 81f9cd0: Resolve ByLayer lineweights from the layer table for LWDISPLAY so entities on layers with absolute millimetre weights (for example colorwh Viewports) show fat strokes instead of staying 1px hairlines. Keep rectangular viewport borders as AutoCAD device hairlines so they do not pick up the Viewports layer weight.
- 53276b3: Repaint shared INSERT template vertex colours when the canvas background flips.

  Title-block linework that is ByLayer on an ACI-7 layer is GPU-instanced in shared-geometry batches outside the origin batch maps. Theme flips previously updated packed batches and unbatched leaves only, so white ink baked under a dark model background stayed invisible on paper layouts (`makeall.dwg` ANSI A/D handle 752). `repaintForegroundMaterials` now walks shared-geometry batches and rewrites their shared `color` attribute.

- b0b338a: Restore paper-viewport stencil state on shared batch materials.

  Clipped layout viewports temporarily enable EqualStencilFunc on model-space materials. Shared-geometry batches hang the same material on a parent and child, so the second snapshot captured the clipped state and restore wrote it back. Returning to Model then hid those batched lines until a reload. Each material is now snapshotted once.

- c83f1c3: Keep packed vertex colours when CPU-clipping XCLIP'd fills and lines.

  Spatially clipped INSERTs keep coalesced fills and LineSegments unbatched. CPU truncation rebuilt those buffers with only `position`, so vertex-colour materials drew black on the dark model-space canvas. The same black ink remained visible on white paper layouts. Clipping now interpolates `color` (and other per-vertex attributes) and copies vertex-colour binding metadata onto the truncated buffers.

## 1.8.8

### Patch Changes

- feat: adds HTML host orbit camera positioning with world-to-clip reporting, and fixes the inline MTEXT/TEXT editor so layout matches the drawing (line spacing, widthFactor, annotative alignment, no spurious wrap). Sibling TABLE/INSERT text stays visible when one glyph rebuilds, and MCP keeps the opened drawing across headed/headless visible switches

## 1.8.7

### Patch Changes

- feat: extends the HTML host bridge with 2D camera controls (set-camera, pan, fit-bounds), opt-in camera reporting with world-to-CSS transforms, and zoom-at for anchoring zoom on a CSS pixel. Also improves the MCP server setup guide and tool auto-triggering

## 1.8.6

### Patch Changes

- 5c5cafe: Preserve INSERT XCLIP (`userData.spatialClip`) when the headless HTML exporter splits multi-layer block references into per-layer fragments, matching the live viewer so offline HTML applies spatial filters. Also harden nested XCLIP display-boundary draws under block-line coalesce: standalone primitive hooks for real line entities, and `addChild` skips coalesced stand-ins so older data-model builds do not crash.
- fix: preserves INSERT XCLIP on headless HTML multi-layer fragments and hardens nested clip draws under block-line coalesce, and fixes PDF Zoom Smart so a denser far stray island no longer wins over the spatially larger site when count and weight disagree. Also frames Smart/Extents from painted draw-op bounds and bumps data-model / libredwg-converter to 1.16.21 / 3.16.21

## 1.8.5

### Patch Changes

- 13187e9: Drawing text inside a large block insert is no longer quadratic in the size of the block: before mesh glyphs are batched, only the parent's own world matrix is refreshed, instead of the world matrices of the parent's whole subtree (every object of the block) once per text. Glyphs are placed with the parent's current matrix as before.
- ea9cbf9: Mesh-glyph InstancedMesh batching no longer drops the captured placement AABB from the entity selection box: `updateSelectionBox` now treats that AABB as geometry (and unions it with any remaining child ink) instead of replacing it with the logical renderer box alone.
- 36b4140: Fix shredded TrueType mesh-glyph text on large-coordinate drawings by bucketing InstancedMeshes into spatial cells, isolating shared unit-glyph geometry/materials per mesh, pruning orphan meshes on TEXT/MTEXT rebuild, and rescheduling the mesh-glyph flush when convert work is still draining.
- 272fb0d: Fix PDF framing for XCLIP’d multi-sheet drawings: shrink INSERT page fit to the keep-interior clip window, keep Zoom Smart on clipped roots (not leaf clusters), and use PDF drawable Smart/Extents instead of the canvas fitBox so neighboring sheets stay on the page. Async IMAGE boxes rebase through the entity CTM so they do not inflate model-space framing.
- feat: adds AutoCAD-compatible XCLIP, CLIP, and IMAGECLIP for block and image cropping, streams text after the open overlay with optional background loading, and exposes HTML host viewer and cursor controls. ViewCube hover matches AutoCAD’s face partitions, mesh-glyph batching stays stable on large drawings, and PDF Smart framing keeps XCLIP sheets and dominant clusters on page
- 9d0bf5e: Add AutoCAD-compatible XCLIP for block references / xrefs: new boundary (rectangular, polygonal, select polyline, invert), ON/OFF/Delete/Polyline/Clipdepth prompts, WebGL spatial clipping (material planes + CPU truncation for fills/lines), and matching PDF path clipping. Bumps `@mlightcad/data-model` / `@mlightcad/libredwg-converter` to 1.16.18 / 3.16.18 for `AcDbSpatialFilter` support.

## 1.8.4

### Patch Changes

- b2f171c: Keep MTEXT canvas-coloured background masks at the drawing background when selected or hovered, so glyphs stay readable; wipeout-only fills still take the highlight tint.
- feat: adds live viewer open lifecycle events with operationId correlation (documentRead, initialSceneReady, openFailed, openCancelled), queues overlapping opens, and fails fast on zero-sized canvases. Keeps MTEXT background masks readable under selection highlight, bumps data-model/libredwg/mtext stacks, and redesigns the editor demo landing with an options shell

## 1.8.3

### Patch Changes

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

- d48d6ce: Fix mesh-glyph picking so title-block INSERTs with border text are not selectable via the empty interior of the glyph union AABB; precise picks use per-placement boxes.
- 9736c9a: Add an Options dialog (`OPTIONS` / `OP`) for display and selection preferences, wire `SELECTIONEFFECTCOLOR` into selection highlight paint, and align `PICKBOX` / `CURSORSIZE` with AutoCAD semantics (including syncing cursor size from the document on open).
- feat: adds an Options dialog for display, selection, and mouse bindings, plus HTML host bridge lifecycle signals and opt-in 3D navigation in exports. Open-file progress can hide branding, locale picker choices are host-configurable, and Layout PDF plot/margins are fixed. Speeds up HTML export asyncDraw and PDF group removals, restores frustum culling in the offline HTML viewer, and hardens mesh-glyph picking and runtime plugin import packaging

## 1.8.2

### Patch Changes

- feat: adds AutoCAD-style ViewCube 3D navigation with compass overlay, UCS Z-axis when tilted, and smoother orbit/UCS interactions. Floating chrome is device-gated (shortcut toolbar on handhelds, ViewCube on desktop), with command-line, ribbon, and visibility commands plus per-viewer shortcut toolbars including the diff viewer. Speeds up ACEX HTML export encoding and adds ja/ko locales for the diff viewer.
- ad2e577: Add AutoCAD-style ViewCube 3D navigation: 26 clickable faces/edges/corners, drag orbit, home SW isometric, face roll and adjacent-face switches, with orthographic camera orientation support in the view layer. Show the UCS icon Z axis (blue) when the view is tilted.

## 1.8.1

### Patch Changes

- 14f74e8: Add SHADEMODE/VSCURRENT for mesh wireframe vs shaded drawing, paint hatch HPBACKGROUNDCOLOR in the viewer/PDF/HTML export, and retarget stale ByBlock MText glyphs to the canvas foreground.
- 5d59256: Hatch: skip boundary paths whose edges do not form a closed loop, matching AutoCAD. Such paths were closed implicitly and filled, so stray hatches that AutoCAD hides showed up in the viewer and in HTML export.
- feat: adds SHADEMODE and VSCURRENT commands and paints hatch HPBACKGROUNDCOLOR in the viewer and in PDF/HTML exports, renders indexed triangle meshes, and splits exported INSERTs by layer so geometry on hidden layers stays hidden. Hatches no longer fill boundary paths AutoCAD treats as open, stale ByBlock MText glyphs follow the canvas foreground color, and UCS icon hit-testing plus zoom/pan are fixed.

## 1.8.0

### Minor Changes

- 228004a: Add layer preview mode to `cad.view.capturePreview`.
  - `cad.view.capturePreview({ layers: ['A', 'B'] })` renders only model-space geometry on those layers (INSERTs contribute just their fragments on those layers) and frames the PNG to the combined extents of the layers, so the image has no large empty margins. Names are case-insensitive; unknown names throw; `layers` cannot be combined with `selection`.
  - `CaptureDrawingPreviewFailure` adds `'no-layers'`; `normalizeCadCapturePreviewOptions` returns `NormalizedCadCapturePreviewOptions`.
  - New `AcApEntityPreviewConvertor.captureLayers`, `AcTrLayout.findLayers` / `computeLayerPreviewBoundsBox` / `createLayerPreviewRoot`, `AcTrLayer.getEntityIds` / `computeContentBoundingBox`, and `AcTrBatchedGroup.getEntityIds`.

- 05ce536: feat: completes PDF import with pdftext OCR, pdfhatch and pdfdim recovery plus review palettes, and adds Smart Blocks Search and Detect. New SCALE, LEADER/MLEADER, UCS, named-view and clipboard commands land alongside a shared LLM settings plugin, an SVG Open converter, the AI ribbon tab, and the simple UI folded into cad-simple-viewer.
- 0d92680: fix: makes published type declarations resolve under moduleResolution nodenext by emitting explicit .js import specifiers, keeps middle-button panning working while the PAN command is active, and upgrades realdwg-web to 1.15.30 to pick up the latest data-model and DWG conversion fixes.
- 39d0a82: feat: makes the Properties palette editable in Write mode, lets plugins register ribbon menus and palettes, and opens BDETECT with an options panel. Agent redraw adds evidence-tracked cad.redraw with pixel comparison plus a clearer busy and context meter. PDF import recognizes dimensions and exploded text via local PaddleOCR, honours image clips and hatch order, and HTML package zips include a drawing thumbnail. Also fixes elevated geometry clipping, block linework precision, and Model_Space placeholders while reading.
- 8ce90b5: feat: renames `@mlightcad/cad-viewer` to `@mlightcad/cad-editor`, adds headless PDF export with monochrome mode plus script savePdf/saveHtml APIs, and ships richer entity snapshots for drawing analysis. Agent settings move to a multi-provider model catalog with collapsible tool-call groups. Canvas typing starts commands with Space to confirm or repeat, and coordinate entry matches AutoCAD syntax. Public HTML/PDF core exports use AcExHtml/AcExPdf prefixes; hatch, wipeout, and PDF-export hangs are fixed
- feat: renames the published package to @mlightcad/cad-editor and delivers AutoCAD-style modify tools (TRIM, EXTEND, FILLET, CHAMFER, JOIN, MIRROR, EXPLODE, SCALE, arrays), HATCH parity, UCS/UCSICON, and an editable Properties palette. PDF import gains recover modes with dimension, hatch, block and exploded-text recognition (local PaddleOCR), Smart Blocks BSEARCH/BDETECT, shared LLM settings, and a plugin UI registry. Also opens SVG drawings, adds LEADER/MLEADER, and hardens PDF/HTML export framing and reading-mode display.

### Patch Changes

- 6551be6: fix: keep wipeouts and MTEXT canvas masks fused with the paper background when their layer refreshes to ACI 7

  Background fills were still eligible for ByLayer colour sync, so a layer-table
  update that supplied ACI 7 (black on light paper) overwrote MODELBKCOLOR /
  PAPERBKCOLOR tracking. Materials marked `isBackgroundFill` now skip layer
  colour refresh and are not stored as ByLayer-colour. Bumps `@mlightcad/data-model`
  to 1.15.22 and `@mlightcad/libredwg-converter` to 3.15.22 for the matching
  MTEXT mask / wipeout trait flags.

- 2632f9e: Fix jig previews and pasted blocks drawing with thicker lines than the drawing. Transient previews (PASTECLIP, MOVE, COPY, grip edits, ...) used to force lineweights on, so they showed fat lines with LWDISPLAY off, and a block template built for the preview was then reused for the committed entity. Previews now follow LWDISPLAY like the entities they preview. `AcTrRenderer` also reports `cacheVariant`, so block templates built with lineweights shown are cached apart from regular ones.
- 206a3d2: Fix jagged block linework at survey-scale coordinates (e.g. contour polylines at X ~ 3.36e7). Block-template compaction baked each leaf's absolute translation into float32 vertices before subtracting the bucket origin, and simple block lines were staged in a float32 buffer, so vertices snapped to a 4-unit grid. Both paths now rebase in float64 before storing float32.
- 2018b40: Fix window (left-to-right) selection of INSERTs whose block contains MTEXT/TEXT. The renderer's logical text box is local to the rendered object, but it was treated as world space and mapped through the inverse INSERT matrix, so block text ended up indexed at block-local coordinates and the INSERT's spatial bounds stretched far outside its visible geometry. Attribute text (drawn under the inverse INSERT matrix) keeps its previous, correct bounds.
- e4d1399: Fix elevated geometry (e.g. survey contour polylines at elevation 1000+) being clipped out of plan views. The orthographic camera used a fixed depth band of WCS Z −500…500; it now grows to the Z extent of the drawing (`AcTrCamera.fitDepthRange`, `AcTrLayout.depthRange`) for the main view, paper-space viewports, the snap loupe and entity previews.
- f8fac23: Empty TEXT/ATTRIB strings no longer contribute a logical insertion box to INSERT spatial-index children, so a left-to-right window around a stamp (including a second MOVE after relocating title-block companions) still selects the INSERT when a far empty ATTRIB would otherwise reject containment. Entity reconverts after MOVE also share the serial convert queue instead of racing parallel batchConvert runs.
- 8d904c1: Ignore absurd WCS Z values (~1e83) when fitting the orthographic depth band so corrupt model-space vertices no longer blank paper-space opens.
- 8355362: Skip the false "Failed to convert hatch boundaries!" warning for zero-area out-and-back hatch loops that cannot produce fill geometry.
- 85cfbfc: Keep ~1:1 paper-default viewport detection on the tight position window so real model viewports whose viewCenter lands inside the paper box are not skipped (r14-frozen Layout1); only zoomed paper views use the wider title-block pan tolerance.
- 8355362: Fix PDF paper-space framing that collapsed onto a title-block stamp: size-weight extent clustering, skip zero-size TEXT points, keep INSERT parent boxes, and treat paper defaults panned within the viewport rectangle as non-model viewports.
- cfb4cc6: Retry PolyBool hatch loop repair with nearby epsilon values when the primary epsilon hits a zero-length segment, so near-coincident self-intersections no longer fall back unrepaired with a console warning.
- e27a600: Reading mode now forces TrueType TEXT/MTEXT mesh glyphs to black so yellow or white text no longer stays invisible on the white canvas.
- 5519a1e: Reading mode no longer tints textured IMAGE/OLE meshes to black, so embedded pictures stay visible on the white canvas.
- 9a09628: Pin the default font CDN to `cad-data@main`, bump `@mlightcad/mtext-renderer` to 0.13.10 (catalog refresh + preferred-type glyph fallback), and give headless PDF/HTML export the same stale-`fonts.json` revalidation and GitHub raw fallback as the browser viewer.
- cafbb8f: fix: keep frozen INSERT geometry exportable and toggleable like AutoCAD

  Freeze still hides the whole reference, but HTML/PDF export now converts and
  reparents nested fragments so frozen layers can start invisible and be toggled
  back on. Off INSERT layers keep converting nested on-layer geometry. Layer
  manager freeze/lock icons use AutoCAD-like blue/yellow colors.

- f5b6152: fix(three-renderer): repair hatch loops that draw an edge twice

  `resolveSelfIntersectingHatchLoop` now runs the PolyBool segments through a
  union selection before rebuilding rings, so edges without fill on either side
  are dropped. A spike drawn out and back no longer makes the repair fail (and
  leak fill outside the boundary), and a notch reached along a doubled edge is no
  longer filled in.

- 7399150: fix: HTML export keeps IMAGE/OLE on their real layer, and offline viewers can turn initially-off layers back on after CPU geometry release
- 29d8375: fix: skip in-batch selection overlays in HTML export

  Mark shared INSERT and mesh-glyph highlight overlays with
  `transientHighlight` so HTML export does not bake the cyan selection
  tint into the offline scene.

- f8fac23: Add JOIN (`J`) and MIRROR (`MI`) modify commands with ribbon entries, live mirror preview, MIRRTEXT-aware text copies, and mirrored-INSERT mesh-glyph drawing. Clone-and-transform copies stay in the source entity's owner space (model or paper).
- 1cf426f: fix: keep the camera when regenerating for LWDISPLAY, and toggle lineweights without a full rebuild after the first fat-line upgrade

  LWDISPLAY used to call `clear()` + regen on every toggle, which snapped the view back to the origin. REGEN now preserves layout cameras via `clearForRegen()`, and after the scene has fat-line geometry later toggles only flip `linewidth` (including batch-owned material clones).

- aeaed4c: fix: keep MTEXT background masks under their glyphs after INSERT compact

  `AcTrGroupCompactor` now rebuilds compacted block children in the original
  relative order instead of appending non-mergeable wrappers (empty `AcTrMText`
  shells) before singleton meshes. That restores the mask-then-glyphs packing
  order so draw-order Z no longer lets a canvas-coloured MTEXT mask hide its
  own text inside title-block INSERTs.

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

- 43c3a93: Fix PDF import of labels drawn over white panels.
  - PDF import honours the clip around an image: a full picture clipped down to a detail (e.g. a QR code) now imports as that detail only, instead of the whole picture.
  - Overlapping solid hatches now draw in creation order, so a later fill covers an earlier one (a coloured drop on a white label panel) while every hatch stays under linework.
  - Black PDF text and linework painted on a white fill keep a fixed black colour instead of ACI 7, so they stay readable on a dark canvas.
  - Coloured fills that a different-coloured digit sits on (water-efficiency drops) are no longer removed as outlines of that digit.

- 84f82ff: `pdftext` (Recover Texts) now recognizes all lines at once: lines are read from the glyph dictionary, every other line goes to the AI model in a few batch requests (up to 20 line images each), and the whole selection is converted in one step without per-line confirmation. Only lines nothing could read are still prompted. When text recognition fails (invalid API key, network, quota, unexpected answer), the reason is shown instead of being silently ignored.

  `AcApTextRecognitionService` gains `recognizeBatch()` and an `onError` option on `recognize()` / `recognizeBatch()`; recognizers can implement the optional `recognizeBatch` method.

  Erasing many entities at once is much faster: `AcApEntityService.eraseEntities` removes them from each block in one pass instead of scanning the block per entity, and the view removes them in bulk (`AcTrBatchedGroup.removeEntities`, `AcTrScene.removeEntities`), compacting each geometry batch once instead of once per entity. Converting about 6000 PDF text strokes in a 93,000-entity drawing went from over 40 seconds of frozen UI to about half a second.

- 05b2041: Fix three issues found when recovering text with `pdftext`:
  - **Hide original strokes did nothing the first time.** Hiding an entity collapses its batch slot, but only set `needsUpdate`. While a batch attribute still had update ranges recorded by earlier appends, three.js uploaded just those ranges, so the change stayed on the CPU until a later full upload (the second toggle). The draw-visibility strategies now record the range they change.
  - **Merged MTEXT moved down.** The viewer anchors MTEXT on its drawn glyphs, so a top-left anchor at the cap height pushed text whose glyphs are shorter than the cap height (e.g. CJK) down. Merged text is now attached bottom-left at the ink bottom of its last line, like a TEXT at its baseline.
  - **Merged MTEXT lost the gaps between characters.** Letter-spaced text such as "剪 力 墙 身 表" or "标 高" is now merged with the number of spaces that keeps each character at its original place (measured in the chosen fonts), also between CJK characters.

  `AcApFontUtil.measureTextWidth` now matches the renderer (`@mlightcad/mtext-renderer` 0.13.9): each glyph is sized with the scale of the font that supplies it, so a CJK cell of `txt.shx` + `gbcbig.shx` measures one text height (it measured 4/3), and a space advances by the style font's space glyph at the text height. This also fixes width auto-fit of recovered and imported CJK text.

- 29d8375: feat: adds a lightweight `@mlightcad/cad-simple-viewer/file-open-panel` landing entry so demos can pick a drawing before loading the full viewer, and fuzzy layer-name search in the simple UI layer panel. PDF and HTML export now respect Off, Frozen, and no-plot layers; HTML keeps OLE/IMAGE layer toggles working after geometry release and skips baking selection overlays into the offline scene
- ea0c8b5: fix: keeps MTEXT background masks under their glyphs after INSERT compact by preserving original child order in the group compactor, and loads OrbitControls via an explicit .js import so ESM resolution does not break. Also upgrades mtext-renderer to 0.13.8 and mtext-input-box to 0.3.8
- d3ca80e: feat: adds drawDim\* script APIs for real dimensions, suggested-task prompts and a context-usage ring in the agent palette, and narrower entity queries so large drawings avoid script_timeout. Also frames the first Model visit from converted geometry when opening into a paper layout so ZOOM Original does not land on a blank view
- b4306a7: fix: stop shared complex-linetype / repeated glyphs from landing at 2P after flatten

  After `AcTrGroup` flatten, empty glyph shells keep `matrixAutoUpdate = false`
  with placement already in `matrix`. Shared draw reset `position`/`rotation`
  alone and left that stale matrix, so `collapseInverseParentTransformIntoPlacement`
  baked P into children and placement was applied again. Recompose `matrix` from
  TRS after each reset/restore. Also bump `@mlightcad/data-model` to 1.15.23,
  `@mlightcad/libredwg-converter` to 3.15.23, `@mlightcad/mtext-renderer` to
  0.13.9, and `@mlightcad/mtext-input-box` to 0.3.9.

## 1.8.0-preview.6

### Minor Changes

- feat: makes the Properties palette editable in Write mode, lets plugins register ribbon menus and palettes, and opens BDETECT with an options panel. Agent redraw adds evidence-tracked cad.redraw with pixel comparison plus a clearer busy and context meter. PDF import recognizes dimensions and exploded text via local PaddleOCR, honours image clips and hatch order, and HTML package zips include a drawing thumbnail. Also fixes elevated geometry clipping, block linework precision, and Model_Space placeholders while reading.

### Patch Changes

- 206a3d2: Fix jagged block linework at survey-scale coordinates (e.g. contour polylines at X ~ 3.36e7). Block-template compaction baked each leaf's absolute translation into float32 vertices before subtracting the bucket origin, and simple block lines were staged in a float32 buffer, so vertices snapped to a 4-unit grid. Both paths now rebase in float64 before storing float32.
- e4d1399: Fix elevated geometry (e.g. survey contour polylines at elevation 1000+) being clipped out of plan views. The orthographic camera used a fixed depth band of WCS Z −500…500; it now grows to the Z extent of the drawing (`AcTrCamera.fitDepthRange`, `AcTrLayout.depthRange`) for the main view, paper-space viewports, the snap loupe and entity previews.
- 9a09628: Pin the default font CDN to `cad-data@main`, bump `@mlightcad/mtext-renderer` to 0.13.10 (catalog refresh + preferred-type glyph fallback), and give headless PDF/HTML export the same stale-`fonts.json` revalidation and GitHub raw fallback as the browser viewer.
- 43c3a93: Fix PDF import of labels drawn over white panels.
  - PDF import honours the clip around an image: a full picture clipped down to a detail (e.g. a QR code) now imports as that detail only, instead of the whole picture.
  - Overlapping solid hatches now draw in creation order, so a later fill covers an earlier one (a coloured drop on a white label panel) while every hatch stays under linework.
  - Black PDF text and linework painted on a white fill keep a fixed black colour instead of ACI 7, so they stay readable on a dark canvas.
  - Coloured fills that a different-coloured digit sits on (water-efficiency drops) are no longer removed as outlines of that digit.

## 1.8.0-preview.5

### Minor Changes

- fix: makes published type declarations resolve under moduleResolution nodenext by emitting explicit .js import specifiers, keeps middle-button panning working while the PAN command is active, and upgrades realdwg-web to 1.15.30 to pick up the latest data-model and DWG conversion fixes.

## 1.8.0-preview.4

### Minor Changes

- 228004a: Add layer preview mode to `cad.view.capturePreview`.
  - `cad.view.capturePreview({ layers: ['A', 'B'] })` renders only model-space geometry on those layers (INSERTs contribute just their fragments on those layers) and frames the PNG to the combined extents of the layers, so the image has no large empty margins. Names are case-insensitive; unknown names throw; `layers` cannot be combined with `selection`.
  - `CaptureDrawingPreviewFailure` adds `'no-layers'`; `normalizeCadCapturePreviewOptions` returns `NormalizedCadCapturePreviewOptions`.
  - New `AcApEntityPreviewConvertor.captureLayers`, `AcTrLayout.findLayers` / `computeLayerPreviewBoundsBox` / `createLayerPreviewRoot`, `AcTrLayer.getEntityIds` / `computeContentBoundingBox`, and `AcTrBatchedGroup.getEntityIds`.

- feat: completes PDF import with pdftext OCR, pdfhatch and pdfdim recovery plus review palettes, and adds Smart Blocks Search and Detect. New SCALE, LEADER/MLEADER, UCS, named-view and clipboard commands land alongside a shared LLM settings plugin, an SVG Open converter, the AI ribbon tab, and the simple UI folded into cad-simple-viewer.

### Patch Changes

- 2632f9e: Fix jig previews and pasted blocks drawing with thicker lines than the drawing. Transient previews (PASTECLIP, MOVE, COPY, grip edits, ...) used to force lineweights on, so they showed fat lines with LWDISPLAY off, and a block template built for the preview was then reused for the committed entity. Previews now follow LWDISPLAY like the entities they preview. `AcTrRenderer` also reports `cacheVariant`, so block templates built with lineweights shown are cached apart from regular ones.
- 2018b40: Fix window (left-to-right) selection of INSERTs whose block contains MTEXT/TEXT. The renderer's logical text box is local to the rendered object, but it was treated as world space and mapped through the inverse INSERT matrix, so block text ended up indexed at block-local coordinates and the INSERT's spatial bounds stretched far outside its visible geometry. Attribute text (drawn under the inverse INSERT matrix) keeps its previous, correct bounds.
- cafbb8f: fix: keep frozen INSERT geometry exportable and toggleable like AutoCAD

  Freeze still hides the whole reference, but HTML/PDF export now converts and
  reparents nested fragments so frozen layers can start invisible and be toggled
  back on. Off INSERT layers keep converting nested on-layer geometry. Layer
  manager freeze/lock icons use AutoCAD-like blue/yellow colors.

- 1cf426f: fix: keep the camera when regenerating for LWDISPLAY, and toggle lineweights without a full rebuild after the first fat-line upgrade

  LWDISPLAY used to call `clear()` + regen on every toggle, which snapped the view back to the origin. REGEN now preserves layout cameras via `clearForRegen()`, and after the scene has fat-line geometry later toggles only flip `linewidth` (including batch-owned material clones).

- 84f82ff: `pdftext` (Recover Texts) now recognizes all lines at once: lines are read from the glyph dictionary, every other line goes to the AI model in a few batch requests (up to 20 line images each), and the whole selection is converted in one step without per-line confirmation. Only lines nothing could read are still prompted. When text recognition fails (invalid API key, network, quota, unexpected answer), the reason is shown instead of being silently ignored.

  `AcApTextRecognitionService` gains `recognizeBatch()` and an `onError` option on `recognize()` / `recognizeBatch()`; recognizers can implement the optional `recognizeBatch` method.

  Erasing many entities at once is much faster: `AcApEntityService.eraseEntities` removes them from each block in one pass instead of scanning the block per entity, and the view removes them in bulk (`AcTrBatchedGroup.removeEntities`, `AcTrScene.removeEntities`), compacting each geometry batch once instead of once per entity. Converting about 6000 PDF text strokes in a 93,000-entity drawing went from over 40 seconds of frozen UI to about half a second.

- 05b2041: Fix three issues found when recovering text with `pdftext`:
  - **Hide original strokes did nothing the first time.** Hiding an entity collapses its batch slot, but only set `needsUpdate`. While a batch attribute still had update ranges recorded by earlier appends, three.js uploaded just those ranges, so the change stayed on the CPU until a later full upload (the second toggle). The draw-visibility strategies now record the range they change.
  - **Merged MTEXT moved down.** The viewer anchors MTEXT on its drawn glyphs, so a top-left anchor at the cap height pushed text whose glyphs are shorter than the cap height (e.g. CJK) down. Merged text is now attached bottom-left at the ink bottom of its last line, like a TEXT at its baseline.
  - **Merged MTEXT lost the gaps between characters.** Letter-spaced text such as "剪 力 墙 身 表" or "标 高" is now merged with the number of spaces that keeps each character at its original place (measured in the chosen fonts), also between CJK characters.

  `AcApFontUtil.measureTextWidth` now matches the renderer (`@mlightcad/mtext-renderer` 0.13.9): each glyph is sized with the scale of the font that supplies it, so a CJK cell of `txt.shx` + `gbcbig.shx` measures one text height (it measured 4/3), and a space advances by the style font's space glyph at the text height. This also fixes width auto-fit of recovered and imported CJK text.

- b4306a7: fix: stop shared complex-linetype / repeated glyphs from landing at 2P after flatten

  After `AcTrGroup` flatten, empty glyph shells keep `matrixAutoUpdate = false`
  with placement already in `matrix`. Shared draw reset `position`/`rotation`
  alone and left that stale matrix, so `collapseInverseParentTransformIntoPlacement`
  baked P into children and placement was applied again. Recompose `matrix` from
  TRS after each reset/restore. Also bump `@mlightcad/data-model` to 1.15.23,
  `@mlightcad/libredwg-converter` to 3.15.23, `@mlightcad/mtext-renderer` to
  0.13.9, and `@mlightcad/mtext-input-box` to 0.3.9.

## 1.8.0-preview.3

### Patch Changes

- feat: adds drawDim\* script APIs for real dimensions, suggested-task prompts and a context-usage ring in the agent palette, and narrower entity queries so large drawings avoid script_timeout. Also frames the first Model visit from converted geometry when opening into a paper layout so ZOOM Original does not land on a blank view

## 1.8.0-preview.2

### Patch Changes

- aeaed4c: fix: keep MTEXT background masks under their glyphs after INSERT compact

  `AcTrGroupCompactor` now rebuilds compacted block children in the original
  relative order instead of appending non-mergeable wrappers (empty `AcTrMText`
  shells) before singleton meshes. That restores the mask-then-glyphs packing
  order so draw-order Z no longer lets a canvas-coloured MTEXT mask hide its
  own text inside title-block INSERTs.

- fix: keeps MTEXT background masks under their glyphs after INSERT compact by preserving original child order in the group compactor, and loads OrbitControls via an explicit .js import so ESM resolution does not break. Also upgrades mtext-renderer to 0.13.8 and mtext-input-box to 0.3.8

## 1.8.0-preview.1

### Patch Changes

- 7399150: fix: HTML export keeps IMAGE/OLE on their real layer, and offline viewers can turn initially-off layers back on after CPU geometry release
- fix: skip in-batch selection overlays in HTML export

  Mark shared INSERT and mesh-glyph highlight overlays with
  `transientHighlight` so HTML export does not bake the cyan selection
  tint into the offline scene.

- feat: adds a lightweight `@mlightcad/cad-simple-viewer/file-open-panel` landing entry so demos can pick a drawing before loading the full viewer, and fuzzy layer-name search in the simple UI layer panel. PDF and HTML export now respect Off, Frozen, and no-plot layers; HTML keeps OLE/IMAGE layer toggles working after geometry release and skips baking selection overlays into the offline scene

## 1.8.0-preview.0

### Minor Changes

- feat: renames `@mlightcad/cad-viewer` to `@mlightcad/cad-editor`, adds headless PDF export with monochrome mode plus script savePdf/saveHtml APIs, and ships richer entity snapshots for drawing analysis. Agent settings move to a multi-provider model catalog with collapsible tool-call groups. Canvas typing starts commands with Space to confirm or repeat, and coordinate entry matches AutoCAD syntax. Public HTML/PDF core exports use AcExHtml/AcExPdf prefixes; hatch, wipeout, and PDF-export hangs are fixed

### Patch Changes

- 6551be6: fix: keep wipeouts and MTEXT canvas masks fused with the paper background when their layer refreshes to ACI 7

  Background fills were still eligible for ByLayer colour sync, so a layer-table
  update that supplied ACI 7 (black on light paper) overwrote MODELBKCOLOR /
  PAPERBKCOLOR tracking. Materials marked `isBackgroundFill` now skip layer
  colour refresh and are not stored as ByLayer-colour. Bumps `@mlightcad/data-model`
  to 1.15.22 and `@mlightcad/libredwg-converter` to 3.15.22 for the matching
  MTEXT mask / wipeout trait flags.

- f5b6152: fix(three-renderer): repair hatch loops that draw an edge twice

  `resolveSelfIntersectingHatchLoop` now runs the PolyBool segments through a
  union selection before rebuilding rings, so edges without fill on either side
  are dropped. A spike drawn out and back no longer makes the repair fail (and
  leak fill outside the boundary), and a notch reached along a doubled edge is no
  longer filled in.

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

- 05fdcf3: fix: rebase mesh-glyph instance matrices around a bucket origin

  Scene-level TrueType glyph InstancedMesh batching baked absolute world
  coordinates into float32 instance matrices, so on large-coordinate
  (georeferenced, e.g. CGCS2000) drawings glyph vertices quantized to
  0.25–2 drawing units and text rendered mangled; hover/selection
  overlays were unaffected, which hid the cause. Instance matrices now
  bake in float64 and are rebased at flush around each bucket's first
  placement, with the origin carried on the InstancedMesh position where
  the CPU's float64 model-view math absorbs it. Highlight overlays parent
  under the InstancedMesh so they inherit the same origin.

- feat: adds dimension drawing commands with an annotation scale selector, rebuilds the Dimension Style Manager with AutoCAD-style tabs, and moves the ribbon dimension tools into the Annotation dropdown. Adds a script-first MCP server with headed/idle session control and `cad.file.saveDxf`, and splits the script runtime into `@mlightcad/cad-script-core`. Fixes repeated redo and redone-entity rendering, box selection through paper-space viewports, offline HTML layout framing, coordinate-bubble drift, embedded raster images, ACI-7 block colours on layer 0, and large-coordinate glyph precision.

## 1.7.8-preview.6

### Patch Changes

- 42351f3: fix: keep explicit ACI-7 block colours on layer 0 instead of inheriting the INSERT layer

  A block entity authored on layer `0` with an explicit ACI-7 (foreground) colour
  was rebound to the INSERT layer's colour, so a title frame that AutoCAD draws
  white rendered red on a red INSERT layer.

  The two cases were indistinguishable: `AcGiSubEntityTraits.color` is stored
  pre-resolved, so ByLayer content on an ACI-7 layer also arrives as an absolute
  ACI 7. `data-model` now records the original provenance on the traits
  (`isColorByLayer`), and `three-renderer` uses it to set `isByLayerColor`
  truthfully. `AcTrInheritedLayerMaterialMapper` can then decide directly: a
  ByLayer colour inherits the INSERT layer, an explicit colour does not.

  Missing bindings (`isByLayerColor == null`, from conversion paths that drop the
  flag) are still inferred from the remaining ByLayer markers, so the earlier
  fixes for ByLayer legend headers (#602) and lost-flag DXF conversions keep
  working.

  The material cache key now includes that provenance. A ByLayer colour on an
  ACI-7 layer and an explicit ACI-7 resolve to the same symbolic colour, so they
  previously shared one cache entry and the first creator's `isByLayerColor`
  leaked to every later user. Which one won depended on draw order, so the same
  title frame could inherit the INSERT colour, and inherited ByLayer content could
  fall back to black on model-space (dark) backgrounds. Traits without provenance
  keep the historical key.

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

- feat: expands mobile and touch review with responsive phone/pad toolbars, a long-press snap loupe, confirmed pick marks, and a command session panel with live metrics. Measurement gains continuous distance, a results list palette, endpoint grips with osnap, unit conversion, and zoom-scaled hairline overlays. HTML export adds multi-file ACEX packages, paper-space background choice, and lazy font catalogs, plus reading mode and a VitePress multi-language docs site

## 1.6.3

### Patch Changes

- feat: ships a CAD diff viewer with MDI document sessions, COMPARE sysvar support, revision-cloud grouping, and polished compare display with shared toolbar icons and a locale picker. Design Review gains callouts attached to shape markups and a reordered review toolbar. HTML export can require expiry and a password. Arabic locale is complete, UI-component locales sync with the CAD viewer, and toolbar SVGs are consolidated with a unified clear icon

## 1.6.2

### Patch Changes

- feat: adds an in-browser DWG/DXF to offline HTML converter, HTML export of paper-space viewports with layout switching, and a drawing layout switcher in the simple-ui toolbar. Object snap gains AutoCAD-style center ticks and intersection snaps. Overlay toolbars keep style controls while markup or measure is selected, restore named ACI colors, and restore undo for deleted entities. Arc-length measure locks onto circles, and hatch fills stay below linework in HTML export.

## 1.6.1

### Patch Changes

- feat: extends Design Review markup and measurement to the HTML viewer with sidecar persistence, aligned review icons, and HTML-only measure overlays that avoid forcing WebGL redraws. Also preserves absolute hatch colours when only lineweight is ByLayer, and documents GitMCP servers in the README and Cursor config

## 1.6.0

### Minor Changes

- feat: adds Design Review markup and measurement overlays with sidecar JSON persistence, undoable edits, draw-style controls, and AutoCAD-style REVCLOUD/SKETCH tools. Review overlays pick by stroke, support in-place text and window/crossing selection, and render on HTML canvas without forcing WebGL redraws. Ships a zero-build CDN bootstrap example, makes LibreDWG DWG support host opt-in, and retires cad-html-exporter-cli in favor of cad-simple-viewer-cli

## 1.5.11

### Patch Changes

- feat: adds headless .scr script support to the simple-viewer CLI and waits for the scene to become idle before export so rendered output is complete. Example app bundles are split so data-model and three stay cacheable, isolating example chunks, and HTML runtime plugin options are fixed for more reliable offline HTML export workflows.

## 1.5.10

### Patch Changes

- feat: speeds up drawing open with progressive loading by default, a direct-batch convert fast path, and smarter rendering-cache heuristics that share compacted INSERT template geometry. Fonts load on demand during text draw, and picking is fixed so hollow lines are not selected via bbox while hatch islands stay selectable

## 1.5.9

### Patch Changes

- feat: this release adds Czech localization, an Attribute Definition dialog, and an About dialog; improves XREF overlays, XATTACH defaults, and INSERT Off/Freeze layer behavior; ships a faster DXF pipeline with compacted block templates; expands offline HTML locales (Czech, Turkish); and documents the proprietary DWG converter plus Read the Docs API publishing

## 1.5.8

### Patch Changes

- feat: expanded the CAD Viewer with Blocks, Layer Manager, Attribute Editor, Count, Memory, and Missing Resources palettes, plus -INSERT support, Xref overlays, overlay drawing support, and numerous rendering, interaction, and workflow improvements

## 1.5.7

### Patch Changes

- feat: added file open dialog, web worker readiness, collapsible toolbar UI, layer/entity refactors, undo/redo, GPU batch previews, and synchronization fixes

## 1.5.6

### Patch Changes

- feat: major update featuring grip point editing, proxy entity support, enhanced HTML export, AutoCAD-style command input, improved large-drawing rendering, SHAPE and dimension support, mobile usability enhancements, and extensive performance, rendering, and stability improvements

## 1.5.5

### Patch Changes

- chore: add version sync check and update deps

## 1.5.4

### Patch Changes

- feat: Text Style dialog, SHAPE rendering, batch visibility/HIDEOBJECTS, and font fallback/CDN; fix zoom-fit bounds, PNG export frustum, paper-space viewport detection, and dev startup deps; add demo links to README

## 1.5.3

### Patch Changes

- chore(deps): reclassify package dependencies and pin lodash-es via pnpm overrides

## 1.5.2

### Patch Changes

- feat: HTML/SVG export plugins, offline viewer enhancements, and ortho/polar tracking

## 1.5.1

### Patch Changes

- feat: adds offline HTML export (self-contained viewer, Playwright CLI, measurement, object snap, OrbitControls), MTEXT editing with ribbon integration and positioning fixes, the OFFSET command, and a Drawing Units (UNITS) dialog with LUNITS/AUNITS formatting. It improves paper-space layout switching, viewport picking, hatch rendering, and DXF/DWG load UX. Infrastructure updates include Node.js 24, pnpm 10, dependency upgrades, and production build/tree-shaking fixes

## 1.5.0

### Minor Changes

- fix: upgrade dependencies to fix some position issues on rendering texts

## 1.4.13

### Patch Changes

- feat: add commands polygon, ellipse, hatch, layer, move, qselect, and pngout

## 1.4.12

### Patch Changes

- fix: fix lots of bugs

## 1.4.11

### Patch Changes

- feat: add measurement feature

## 1.4.10

### Patch Changes

- feat: add line weight supports

## 1.4.9

### Patch Changes

- fix: fix issue 103 and update cad-simple-viewer-demo to be able to verify it

## 1.4.8

### Patch Changes

- feat: support annotation

## 1.4.7

### Patch Changes

- fix: fix issues 89 and 90

## 1.4.6

### Patch Changes

- feat: support ATTDEF ATTRIB entities when reading DXF file

## 1.4.5

### Patch Changes

- fix: fix issues 79 andn 80

## 1.4.4

### Patch Changes

- fix: fix issues 64 and 73

## 1.4.2

### Patch Changes

- feat: supports setting webworker javascript bundle urls in AcApDocManagerOptions

## 1.4.1

### Patch Changes

- feat: fix some issues on rendering linetype and hatch

## 1.4.0

### Minor Changes

- feat: support osnap for insert entity

## 1.3.4

### Patch Changes

- fix: fix issues on rendering times.shx font characters and block with non-zero base point

## 1.3.2

### Patch Changes

- fix: fix regression isssue on rendering block with wrong color

## 1.3.1

### Patch Changes

- feat: upgrade dependencies to fix issue on reading color from dwg file

## 1.3.0

### Minor Changes

- feat: support changing layer color

## 1.2.5

### Patch Changes

- feat: refine input mangager and jig system

## 1.2.4

### Patch Changes

- fix: fix bundle size issue in lastest version of cad-simple-viewer

## 1.2.3

### Patch Changes

- fix: fix bugs on rendering polyline2d and polyline3d

## 1.2.2

### Patch Changes

- fix: fix bugs on rendering polyline2d, polyline3d, and linear dimension

## 1.2.1

### Patch Changes

- fix: fix bug on baseUrl

## 1.2.0

### Minor Changes

- feat: support dxf file with gbk encoding

## 1.1.11

### Patch Changes

- feat: bump version to fix some bugs

## 1.1.10

### Patch Changes

- feat: upgrade dependencies version to fix some bugs

## 1.1.9

### Patch Changes

- fix: fix issue 74, 75, and 76

## 1.1.8

### Patch Changes

- feat: fix bug on zoomToFit

## 1.1.7

### Patch Changes

- feat: show warning message if found some unknown entities after parsed drawing

## 1.1.6

### Patch Changes

- fix: upgrade dependencies to fix issue on parsing entity color when its color is byBlock

## 1.1.5

### Patch Changes

- feat: fix bugs on rendering insert (block reference) entity which contains entities in different layers

## 1.0.20

### Patch Changes

- feat: enable progressive rendering again

## 1.0.19

### Patch Changes

- fix: fix regression issue #60

## 1.0.18

### Patch Changes

- feat: upgrade dependencies to fix bug on rendering shx fonts

## 1.0.17

### Patch Changes

- feat: render mtexts in web worker

## 1.0.16

### Patch Changes

- feat: support batch append for entities

## 1.0.15

### Patch Changes

- fix: fix issue on opening one empty dxf/dwg file

## 1.0.14

### Patch Changes

- feat: add new property 'background' for component MlCadViewer

## 1.0.13

### Patch Changes

- feat: simplify usage of cad-simple-viewer and cad-viewer by using web worker

## 1.0.12

### Patch Changes

- feat: upgrade version of dependencies

## 1.0.11

### Patch Changes

- feat: use extents value from AcDbDatabase to zoom to extents

## 1.0.10

### Patch Changes

- fix: fix bug on getting tranlated entity name in order to show entity information when hovering on one entity

## 1.0.9

### Patch Changes

- fix: upgrade new version of dependencies to fix bugs on getting layer name and line type name

## 1.0.8

### Patch Changes

- fix: catch errors to continue rendering drawing if bigfont characters are found

## 1.0.7

### Patch Changes

- feat: upgrade realdwg-web to version 1.1.8 to fix some bugs

## 1.0.6

### Patch Changes

- feat: upgrade version of realdwg-web to fix some bugs

## 1.0.5

### Patch Changes

- fix: fix dependencies of cad-simple-viewer

## 1.0.4

### Patch Changes

- feat: add property 'canvasId' for MlCadViewer component and update its example and readme

## 1.0.3

### Patch Changes

- feat: upgrade version of data-model package to fix issue on refreshing multiple times when opening one drawing

## 1.0.2

### Patch Changes

- feat: refine MlCadViewer component by adding properties 'url' and 'wait'

## 1.0.1

### Patch Changes

- feat: removing logic to create one example drawing when launching viewer
