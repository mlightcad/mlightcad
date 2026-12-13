# cad-flow — Project Design

> Status: implemented (skeleton, viewer, extraction, conversion, agent loop) · 2026-12-12
> Goal: add a browser-only project to the `cad-viewer` repo that showcases
> MLightCAD's AI capabilities in one place.
> Hard constraints: no dependency on `cad-editor`, no deepseek harness, no new
> tech stack (TypeScript + Vite + Vue 3 only), no backend.
> Layout: the extraction engine and the application live in **one package**,
> `packages/cad-flow`.

---

## 0. Positioning

A WorkBuddy-style minimal home page: the user opens the page → attaches a
DWG/DXF (or an image for generation) → picks a task category → supplies any
required parameters in the prompt box → sees the drawing and the results side
by side. It is a **showcase for MLightCAD's AI capabilities**, not a full
editor.

- This web app is for **marketing and lead generation**. It can hold **several
  attached files at once**, one tab per file in the right-hand drawing panel;
  a task acts on **all attached files of the relevant kind** in one run (all
  DWG/DXF drawings for extraction / conversion, all images for generation).
  The active tab only decides what the live preview shows, not the task scope.
- No persistent task history / left-hand task list (browser-only, no history).
- Tasks are grouped by tabs at the **bottom**, hidden by default, revealed by
  clicking a tab.
- LLM settings is a standalone page that covers the main view and reuses the
  existing settings UI.

## 1. Title (confirmed)

**MLightCAD Flow — Understand Every Drawing**

Subtitle (small, muted): **AI-powered DWG / DXF understanding · extraction ·
generation · conversion**.

The title above is the final copy; it replaces the earlier suggestions.

## 2. User interface

### 2.1 Overall layout

Two layout states, like a typical agent app:

**Welcome** (no message yet) — the composer sits right below the title / tabs,
not at the bottom of the window:

```
┌──────────────────────────────────────────────────────────────────────┐
│            MLightCAD Flow — Understand Every Drawing   [☾] [Lang] [⚙]│  title bar
│           AI-powered DWG / DXF understanding · extraction · ...     │
├──────────────────────────────────────────────────────────────────────┤
│        [ Info Extraction ]   [ Drawing Generation ]   [ Conversion ]│  tabs
│  ┌────────────────────────────────┐                                │
│  │  Prompt input  [plate-a.dwg ×]  │                                │
│  │  ＋                      [↑] │                                │
│  └────────────────────────────────┘                                │
│                 (empty space below)                                 │
└──────────────────────────────────────────────────────────────────────┘
```

**Chatting** (first turn sent) — the title and tab bar are hidden, leaving an
icon-only action row; the composer is pinned at the bottom:

```
┌──────────────────────────────────────────────────────────────────────┐
│                                        [＋] [☾] [Lang] [⚙]        │
├──────────────────────────────────────┬─────────────────────────────┤
│  AI output (reasoning / text / tools │                             │
│  / plain-text results), scrolls      │     Drawing panel           │
│  to the newest line as it streams    │     cad-simple-viewer       │
│                                      │     (opens on attach)       │
│  Task bar (hidden by default)        │                             │
│  ┌────────────────────────────────┐  │                             │
│  │  Prompt input  [plate-a.dwg ×]  │  │                             │
│  │  ＋                      [■] │  │                             │
│  └────────────────────────────────┘  │                             │
└──────────────────────────────────────┴─────────────────────────────┘
```

- `chatStarted` (any message or result) drives the switch: the heading and the
  three tabs are welcome-only, and the task bar closes when chatting starts.
  The `[＋]` "New conversation" icon appears to the left of the theme toggle
  only after a turn has started and stopped (never while streaming).
- The composer's icon button starts a turn (`[↑]`) and becomes Stop (`[■]`,
  with a rotating outer arc) while streaming; it is the single start/stop
  control, the trace panel has no action buttons.
- "New conversation" returns to the welcome state; the settings / theme /
  locale icon buttons stay available in the collapsed action row.
- Chatting layout: the composer is pinned at the bottom of the window and is
  always visible; the AI output area above it owns the scroll and auto-scrolls
  to the newest content while streaming (unless the user scrolls up to read
  history). The task bar sits just above the composer when open.

- No left task bar and no saved task list.
- The drawing panel opens **automatically** as soon as a DWG / DXF (or image)
  is added to the composer, unless the General setting _Auto-open preview
  panel_ is turned off (it defaults to on); before the panel is shown the
  center area spans the full width.
- One attachment chip per added file; the chip matching the active panel tab
  is highlighted. Adding files never replaces the existing ones.

### 2.2 Title bar

- Centered large title, with one muted subtitle line below it (welcome state
  only).
- Icon-only buttons at the top right: "New conversation" (only after a turn
  has started and stopped), theme toggle, locale select, LLM settings (gear)
  → opens the LLM settings page (covers the main view). The right-hand
  drawing panel is closed by an X icon button; a fullscreen toggle sits to its
  left.
- Title, subtitle and icon button `title` / `aria-label` all go through i18n.

### 2.3 Tab bar

- Three tabs: `Info Extraction`, `Drawing Generation`, `Drawing Conversion`.
  Shown only on the welcome screen; hidden once a conversation starts.
- **No tab selected by default**; the task bar is hidden.
- Clicking a tab highlights it and slides in the bottom task bar with that
  category's cards; clicking the same tab again deselects and collapses it;
  switching tabs replaces the card set.
- Selecting a card activates the task in the composer **and collapses the task
  bar**: the bar is a picker, not a persistent palette. Clicking the currently
  active card again clears the selection.
- A collapse button at the task bar's top right also collapses the bar.
  Collapsing a tab does not clear an already selected task — the task chip in
  the composer has its own clear control.

### 2.4 Prompt input

A WorkBuddy-style large rounded input:

- Center textarea; supports file drop; Enter sends, Shift+Enter inserts a
  newline.
- Bottom-left `+` opens a **multi-select** file picker accepting `.dwg/.dxf`
  and images; dropping several files onto the composer works the same way.
  Every accepted file is appended, never replacing an existing one.
- **Adding any file creates a new tab** for it (the newest file becomes the
  active tab) and, when _Auto-open preview panel_ is enabled (default), opens
  the right-hand panel automatically. With that setting off the tab still
  exists as the task target; clicking its chip or the header toggle reveals the
  preview. Each attachment
  renders as its own chip: CAD chips carry a drawing icon, image chips an image
  icon; clicking a chip selects / reopens its tab and hover reveals a remove
  button that closes both the chip and the tab.
- Bottom right: an icon button that starts the turn (up arrow). While the
  agent is streaming it turns into Stop (square) with a rotating outer arc;
  clicking it aborts the run. There is no separate Stop button elsewhere.
- **Task parameters live in the prompt box, not in a separate dialog.** Clicking
  a task card activates that task in the composer: a task chip appears, and if
  the task needs user input, the corresponding labelled parameter fields /
  prompt lines are rendered inside (or immediately above) the textarea.
  Values that can be detected (e.g. summary profile defaults) are prefilled;
  the user completes the rest in the same input. Pressing Send runs
  the active task on **every attached file of the relevant kind**; the right
  panel tab only controls which drawing the preview shows. Tasks with no
  parameters are executed by Send with all matching attachments.
- **LLM not configured**: show a hint above the input (e.g. "LLM is not set up
  yet — complete setup first" + a "Go to settings" button), disable Send and
  every task card, and **do not run any task**. Clicking Send / Go to settings /
  a task card while unconfigured opens the LLM settings page (see §2.7).
- Implementation reference: the composer in
  `cad-agent-plugin/src/ui/AgentChatPanel.vue`. Config loading uses
  `acapLlmLoadConfig` / `acapLlmOnConfigChange` /
  `acapLlmResolveActiveSettings`; model capability uses
  `acapLlmActiveModelSupportsVision`; image attachment preparation follows
  `prepareImageAttachments`.
- With no active task, Send opens a free-form follow-up round with the same
  agent (see §3.7); there is no persisted history across a new conversation.
  The full `AgentChatPanel` from `cad-agent-plugin` is not embedded — the
  composer stays task-oriented.

### 2.5 Drawing panel (tabbed)

- Appears **automatically when the first DWG / DXF (or image) is added** to the
  composer while the General setting _Auto-open preview panel_ is on (default);
  with it off the panel stays closed until opened from a chip or the header
  toggle. Resizable via a divider and closable. The divider supports pointer
  dragging and arrow keys, and keeps a minimum width for both sides.
- **The panel is tabbed — one tab per attached file.** The tab strip shares the
  header row with the fullscreen / close buttons (so no extra row is spent on
  it), scrolls horizontally when tabs pile up, and appears only when more than
  one tab has content; with a single tab the header shows the file name
  instead. When the strip overflows, a `…` button appears **left of the
  fullscreen action**; clicking it opens a dropdown listing every tab so the
  user can activate one that is scrolled out of view (it also scrolls the tab
  into view). The menu closes on outside click / Escape and disappears again
  once all tabs fit. Tab labels are file names (`Generated drawing` for the
  generation scratch document), each with a × control that removes that
  attachment:
  - CAD tabs share the single `cad-simple-viewer` canvas. Selecting a tab
    activates that file's document in the doc manager's MDI session list, so
    switching tabs switches drawings without re-parsing the file.
  - Image tabs show the raster preview of that attachment in a scaled `<img>`.
  - The generated-drawing tab lets the restore task show the uploaded image and
    the reconstructed DXF side by side (by switching tabs) instead of
    replacing one preview with the other.
  - Both tab hosts stay mounted (`v-show`); switching back to the canvas
    re-docks the viewer host and re-syncs the renderer.
- A fullscreen toggle (left of the X) expands the panel over the whole browser
  content area, hiding the split; the same button then exits fullscreen (Escape
  also exits). The canvas is re-synced after every size change.
- **Generation opens the panel automatically.** Starting "Restore Drawing from
  Image" reveals the panel on the generated-drawing tab, creates a blank
  writable document and draws into it, so the intermediate entities appear on
  the canvas as they are created. A live status pill reports the stage
  (preparing / reading image / drawing entities / done / failed) and the number
  of entities drawn. This replaces the previous black-box behaviour where the
  user only saw the trace text and then a DXF download.
- One `AcApDocManager` instance; its host element is moved between the panel
  and a hidden container (`dockViewer` / `showDrawing` / `releaseContainer` in
  `src/viewer.ts`). `src/viewer.ts` keeps a `tab id -> AcApDocument` map:
  `ensureDatabase` either activates an already-open document or opens a new
  MDI session (and never closes the others), `closeDrawing` closes just one
  tab's session, and a small promise queue serializes opens / activations /
  closes so rapid tab switches settle on the last selected file. Attached
  drawings open with `AcEdOpenMode.Read`; the scratch
  document used by generation comes from the shared `CadSession.newDrawing` hook
  in `cad-agent-core` (`acapNewDrawing`), asked for `template: false` so the
  offline blank-DXF path is used instead of fetching the ISO template from the
  CDN. It opens in `AcEdOpenMode.Write` so `executeCadScript` can draw into it.
  Manager creation is single-flight
  (panel watcher and generation can ask at the same time). Shortcut toolbar
  hidden, zoom/pan only; MTEXT worker injected via Blob URL; static copies of
  libredwg / MTEXT workers as in `cad-simple-viewer-demo/vite.config.ts`.
- **Generation never fails on the viewer's state.** `cad.redraw.draw` makes
  `validateCadScript` flag the script as an edit, so `executeCadScript` rejects
  anything but a Write-mode document with `read_only` / `no_document`. The
  restore tool therefore resolves its session at call time with
  `ensureGenerationSession` (`src/viewer.ts`): it verifies the live generated
  document, re-creates a blank one when missing / read-only / retried, and falls
  back to a headless `createDatabaseSession(..., Write)` (plus a bounded setup
  timeout) when the viewer cannot initialize at all. The DXF is always produced;
  only the live preview is lost in the fallback. The catalog session likewise
  has a stable headless scratch document so `execute_cad_script` no longer
  reports `no_document` before the viewer is ready. Starting a generation task
  no longer aborts when panel preparation fails.
- The results panel is text-only: no result table, no per-row `Locate`, no
  export-format buttons. The agent's final prose carries all extracted values.

### 2.6 Task bar

- Hidden by default; slides in from the bottom when a tab is selected, roughly
  200–260 px tall, collapsible/closable.
- Each card: title + one-line description + a `Run` label. Clicking a card
  activates the task in the composer (§2.4); it does not open a separate
  parameter dialog. Domain tags are not used.

- `Info Extraction`:
  1. **Title Block / Drawing Frame Extraction** — detect all frames and read drawing number, name,
     scale, revision, date, etc.; results are written as plain text (Excel on request).
  2. **BOM Extraction** — includes door and window schedules; map columns to standard fields per conventions and
     check item numbers and quantities; results are written as plain text (Excel on request).
  3. **Dimension Extraction** — type, measured value, displayed text, tolerance/fit and owning
     frame; flag overridden text that disagrees with the measured value;
     results are written as plain text (Excel on request).
  4. **Drawing Summary** — one-line summary, title-block identity, content scope, list clues,
     missing items and open questions.

- `Drawing Generation`: 5. **Restore Drawing from Image** — the user attaches a raster image of a
  drawing (screenshot / photo / scanned sheet); the image is previewed in
  the `Source image` tab, and MLightCAD reconstructs an editable DXF in
  the `Generated drawing` tab of the same right-hand panel. The panel opens
  automatically when the task starts and shows the intermediate entities,
  so the two tabs can be used to compare source and result. For now DXF is
  the only supported output format (also offered as a download) and the
  composer shows no parameters for this task.

- `Drawing Conversion` (each operates on **all** attached DWG/DXF drawings, one output file per drawing): 6. **Export to PDF** — reuse `cad-pdf-core` / `cad-pdf-plugin`; the composer
  exposes the `AcExPdfExportOptions` set (model-space framing, layout
  inclusion, text mode, colour mode). 7. **Export to HTML** — reuse `cad-html-core` / `cad-html-plugin` (including
  the viewer runtime asset); the composer exposes the `AcApHtmlExportOptions`
  set (packaging format, background, layers / layouts, initial view, viewer
  mode, 3D navigation, validity, password, chunk size / compression).
  Packaging-specific fields appear only for the selected format. 8. **Export to PNG** — raster snapshot via `AcApRasterImageConvertor`'s
  offscreen render target; the composer exposes a 1x / 2x `resolution`, which
  scales the long side of the live view so 2x is a genuine re-render.

- Running a task expands the results panel as **plain text**: the agent's
  grounded final answer (all extracted fields / rows / numbers), plus short
  check lines. No table preview, no `Locate` buttons, no format selector and
  no JSON / Markdown exports. Excel is opt-in (see §3.7). **No run history is
  stored** (no record of previously executed tasks).

### 2.7 LLM settings page (reuse, don't rewrite)

- A one-page view covering the whole main view; single-column layout (the
  original deepseek-harness style) rather than the current two columns.
- Back arrow at the top left returns to the main view; saved config takes
  effect immediately (via `acapLlmOnConfigChange`).
- **Reuse plan**: make a backward-compatible, small extension to
  `cad-llm-plugin/src/ui/AcUiLlmSettingsDialog.ts`; do not build a second
  settings UI:
  - `layout?: 'columns' | 'stacked'` (default `columns`; existing callers
    unchanged)
  - `onBack?: () => void` (when provided, show a back arrow in the title bar;
    otherwise keep `×` close)
  - `backLabel?: string` (i18n text supplied by the caller)
  - Page mode: caller passes `host` = app root and `closeOnBackdrop: false`;
    all validation/save/model-fetch logic is reused unchanged.

- cad-flow dynamically `import('@mlightcad/cad-llm-plugin')` then calls
  `AcUiLlmSettingsDialog.open(...)`, keeping AI SDK in an async chunk.
- The **General** tab is a cad-flow-owned `content` factory (`createGeneralTab`
  in `src/llm.ts`): locale select, light/dark theme buttons and an
  _Auto-open preview panel_ checkbox. The checkbox reads / writes
  `flowAutoOpenPanel` in `src/preferences.ts` (a `localStorage`-backed Vue
  `ref`, default `true`). All labels go through i18n in all 7 locales; the
  factory is re-invoked when the locale changes so they refresh while open.
- Add the back-button label key in all 7 locales; the `cad-llm-plugin` behavior
  change needs a changeset. Adding pass-through parameters to
  `AcApLlmSettingsService` in `cad-simple-viewer` is optional.

## 3. Implementation mechanism

### 3.0 Confirmed decisions → technical implications

The decisions below are locked in and are reflected throughout the UI and
technical design above and below:

| Decision                                                         | Technical implication                                                                                                                                                                                         |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title: _MLightCAD Flow — Understand Every Drawing_               | Hard-coded only as an i18n key in the title bar; no runtime title selection                                                                                                                                   |
| Task parameters entered in the prompt box                        | Composer owns an `activeTask` + parameter-field schema per task; no modal/drawer component is built                                                                                                           |
| Generation: restore drawing from image; conversion: PDF/HTML/PNG | Four task definitions in `src/core/tasks` wired to image → drawing reconstruction and `cad-pdf-core` / `cad-html-core` / Three.js renderer                                                                    |
| No task runs without LLM configured                              | A single gate in the composer disables task activation and Send when `acapLlmLoadConfig`/status reports no usable config                                                                                      |
| Multiple files, one tab each                                     | State holds `FlowAttachment[]` (`File` + `ArrayBuffer` + tab id); adding files appends them, every file is a task target, and each tab maps to one doc-manager MDI session                                    |
| Batch tasks over all attachments                                 | `FlowAgentRuntime.getAttachedFiles()` exposes all attachments; each `flow_*` tool loops over the applicable ones in a single call and returns per-file results, merged for extraction via `src/core/batch.ts` |
| Convention-pack edits persisted in localStorage                  | `src/core/conventions` reads/writes a versioned localStorage key; no workspace/file API                                                                                                                       |
| Auto-open preview panel is a General option (default on)         | `src/preferences.ts` persists `flowAutoOpenPanel` in localStorage; `attachFiles` gates `viewerOpen` on it while still selecting the new tab                                                                   |

### 3.1 Hard constraints

- No dependency on `cad-editor`; `cad-simple-viewer` is allowed.
- No deepseek harness / React / any new stack; TypeScript + Vite + Vue 3 (as
  already used by `cad-simple-viewer-demo`) + fflate.
- No backend; attached files stay in browser memory.
- **Batch by default**: several files can be open at once and a task acts on
  every file of the relevant kind in a single run (one tool call loops over all
  attachments). The active tab selects only the live preview.
- Attachment count is capped at 20 (`FLOW_MAX_ATTACHMENTS` in
  `src/core/fileLimits.ts`) so memory use and the agent's final text answer stay
  bounded; overflow is reported through the `maxFiles` i18n key.
- Attachment, tab and document-session state lives in
  `src/composables/useFlowAttachments.ts`, keeping `App.vue` focused on the
  task/chat flow.

### 3.2 Package structure (single merged project)

```
packages/
  cad-flow/            [new, private] Vite app + extraction engine in one package
    docs/
      design.md        this document
    src/
      core/            browser-safe extraction engine ported from ../flow
      agent/           Vercel AI SDK agent loop (tools, system prompt, transport)
      composables/     useFlowViewerLayout: splitter / fullscreen geometry
      App.vue          home page, composer + task parameters, viewer, results
      FlowAgentTrace.vue     reasoning / tool-call trace panel
      FlowHeaderActions.vue  header icon actions and locale picker
      i18n/            locale registrations (en/zh/ja/ko/tr/cs/ar)
      styles/          base / panel / overlays CSS, inlined by style.css
      main.ts          entry that assembles the app
    index.html
    vite.config.ts
    tsconfig.json
  cad-llm-plugin/      [small change] settings dialog gains page/stacked options
```

Why one package: the "core" is not published or consumed independently, so a
separate package only adds build/config overhead. Keeping it as a `src/core/`
folder enforces the same one-way dependency while letting the compiler see the
whole project.

Dependency direction (lower layers never depend on higher ones):

```
data-model / cad-script-core (toEntitySnapshot)
        ↓
  cad-flow/src/core  (pure TS; no DOM / Node / three / vue)
        ↓
cad-simple-viewer (DocManager + viewer host)
        ↓
cad-flow/src/ui   (Vue app, composes all capabilities)
        ↘ cad-llm-plugin (settings/config)  ↘ cad-agent-core (script/session catalog)
```

Notes:

- `cad-script-core` is already browser-safe data code; cad-flow only borrows
  the `EntitySnapshot` type and `toEntitySnapshot`, not the script sandbox.
- Generation / conversion reuse `cad-html-core`, `cad-pdf-core`, `three-renderer`
  and their browser plugins; they are not reimplemented here.
- Exported engine APIs stay local to the app; if they become public later, use
  the `AcExFlow*` / `acExFlow*` prefix (aligned with `AcExHtml` / `AcExPdf`).
- `@mlightcad/cad-flow` is private and not published; the small
  `cad-llm-plugin` change follows the repo's changeset process.

### 3.3 Porting boundary from `../flow` (no harness)

| `../flow` module                                                                                 | Treatment                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `automations/{entities,frames,conventions,titleBlock,bom,dimensions,summary,summaryProfiles}.ts` | Port as-is; pure TS consuming `EntitySnapshot[]` + `ConventionPack`                                                                                          |
| `automations/xlsx.ts`                                                                            | Port as-is; `fflate`'s `zipSync` works in the browser                                                                                                        |
| `automations/exporter.ts`                                                                        | Port table/format semantics only; file writes become `Blob` + `URL.createObjectURL` downloads                                                                |
| `automations/registry.ts`                                                                        | Do not port wholesale (`node:fs`, `AutomationEnv` are harness/Node concepts); extract `AutomationDefinition` and the checks convention into a browser runner |
| `convert.ts` (generation/conversion ideas)                                                       | Port algorithms into `src/core/`; hook the existing PDF/HTML cores and renderer for output                                                                   |
| `drawing.ts` / `dwgReader.ts` / `workspace.ts` / `script.ts` / `automationTools.ts`              | Do not port; replace with `AcApDocManager.openDocument(File bytes)` and in-memory handles                                                                    |
| All `dsh-*` / `client/*.tsx` / React UI                                                          | Excluded; UI is rewritten in Vue                                                                                                                             |

### 3.4 File and drawing pipeline

1. `+` / drop → every accepted `File` becomes a `FlowAttachment` (bytes kept as
   an `ArrayBuffer`, DWG uses the existing converter registration), gets its
   own tab and becomes the active tab. The right-hand panel opens only when
   `flowAutoOpenPanel` (General setting, default `true`) is enabled; otherwise
   it stays closed while the tab still drives the task target.
2. Activating a CAD tab → `ensureDatabase(tabId, name, bytes)` either calls
   `activateDocument` on the existing session or `openDocument(name, buffer,
{ mode: Read })` for a new one; the other sessions stay open. Removing a
   tab / chip calls `closeDrawing(tabId)` for that session only.
3. Running a task → for **each** attachment of the relevant kind, build
   `new AcDbDatabase()` + `read()` from its bytes (or reuse the open document's
   `database`) → `toEntitySnapshot` over model space → `EntitySnapshot[]`.
4. Call the pure functions in `src/core/` to get one structured result per
   file; `mergeFlowResults` (`src/core/batch.ts`) folds the extraction results
   into a single `FlowResult` with file-prefixed table titles / checks (unique
   Excel sheet names, attributable text answer). Generation/conversion tasks
   loop over all images / drawings and return one download per file.
5. Render the results as plain text (or download the generated file); Excel is
   downloaded only when the user asks for it. Nothing is written to disk by the
   app itself.

### 3.5 Task → engine mapping

Extraction tasks:

| Task                | Core entry (from `../flow`)                                                          | Key output columns                                                                                                 | Checks                                                                 |
| ------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Title block / frame | `detectFrames` + `readTitleBlock` + `detectConvention`                               | frame, drawing number, name, scale, revision, date, source                                                         | required fields, unique drawing numbers, source trace                  |
| BOM                 | `findBoms` + `bomRecords`                                                            | convention-mapped columns: item / code / name / quantity / material / remarks, drawing number                      | consecutive item numbers, positive quantities, missing-column warnings |
| Dimensions          | `readDimension` + `frameAt`                                                          | type, measured value, displayed text, tolerance/fit, frame, layer, entity id                                       | count reconciliation, overridden text vs measured value flagged        |
| Summary             | `summarizeDrawing` (profiles) for facts; the agent writes the prose from those facts | one-line summary, title-block identity, scope, list clues, missing items, plus a narrative grounded in those facts | frame checks, source traceability                                      |

Generation / conversion tasks:

| Task                       | Implementation                                                                                                                                                                                                                                                   | Output                                                                                                                       |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Restore Drawing from Image | `cad-agent-plugin`'s image-redraw agent loop (shared system prompt / hints in `cad-agent-core`, `cad-agent-core` tool catalog, reference image for `cad.redraw.compare`) run against a writable session (`src/core/redrawAgent.ts` + `src/core/imageRestore.ts`) | editable DXF download with real dimension / text entities + generated drawing rendered progressively in the right-hand panel |
| Export to PDF              | `cad-pdf-core` via browser plugin                                                                                                                                                                                                                                | PDF blob download                                                                                                            |
| Export to HTML             | `cad-html-core` via browser plugin                                                                                                                                                                                                                               | self-contained HTML + viewer assets                                                                                          |
| Export to PNG              | `AcApRasterImageConvertor` offscreen render, composer resolution                                                                                                                                                                                                 | PNG blob download                                                                                                            |

Composer parameters are **not** left to the model: `App.vue` keeps them in
`paramValues`, `runtime.getParams()` publishes them, and `flow_export_drawing`
passes them to `flowExportDrawing`, which resolves them into the typed option
objects consumed by `acexPdfExportDatabase` / `AcApHtmlConvertor.exportToResult`,
and into the scale for the PNG offscreen render.
`src/core/exportParams.ts` holds that pure string → options mapping (including
fallbacks, MiB → bytes conversion and chunk-size clamping) so it can be unit
tested without a browser. The first user message still lists the visible
parameters for the model's awareness, but a password is never written into the
transcript. `TaskParam.showWhen` gates fields that only apply to one HTML
packaging format. `'display'` PDF framing is intentionally not offered because
it requires a host view's `displayBox`.

Extraction results are **text by default**: the agent writes every extracted
field, row and number into its final answer, in the UI locale. Excel export is
kept but is strictly **on demand** — only when the user explicitly asks for an
Excel / XLSX / spreadsheet file does the agent call `flow_export_excel`, which
packs all result tables into one `.xlsx` workbook (one sheet per table) and
downloads it via `fflate`. The `layout` argument adds an opt-in
`attribute-value` form: a single-row result is transposed into attribute /
value columns (see §3.7). JSON / Markdown export buttons and the composer's
export-format selector were removed. The extraction
engines stay deterministic over the parsed database, but **every task is now
driven by an agent loop** (see §3.7): the model inspects the drawing with
`execute_cad_script`, calls the matching `flow_*` task tool, reads its result
and writes the grounded AI summary itself. There is no longer a single
`generateText` call that ends a task at once. **All tasks, including the
deterministic ones, are blocked until an LLM is configured** (decision 4).

### 3.6 i18n / tests / versions

- All new copy (title, tabs, cards, parameter prompts, results, errors, LLM
  settings back label) goes through i18n; per repo convention write real
  translations in `en/zh/ja/ko/tr/cs/ar` and register them in
  `test/i18n/localeCompleteness.spec.ts`.
- Add unit tests under the project using a minimal DXF fixture (see
  `../flow/samples`) to cover the four extractors and convention detection.
- Optional E2E: attachment → automatic panel open (and the General checkbox
  turning that behavior off), multi-file tab switching, task parameter entry
  in the composer, settings round trip, and the LLM gate.
- A user-edited convention pack (enterprise dictionary) is persisted in browser
  localStorage; no workspace file is introduced (decision 6).
- The `cad-llm-plugin` behavior change needs a changeset; the private app is not
  published.

### 3.7 Agent loop (reasoning and acting)

`cad-flow` no longer runs a task as one synchronous call. The execution path
mirrors `cad-agent-plugin`'s conversation mechanism:

```
App.vue (composer)
  -> useFlowChat: @ai-sdk/vue `Chat` + custom in-process ChatTransport
  -> createFlowAgent: Experimental_Agent + stopWhen(stepCountIs(24))
  -> tools: cad-agent-core tool catalog (execute_cad_script)
            + flow_run_extraction / flow_export_drawing / flow_restore_image
            + flow_export_excel (opt-in, user-requested Excel only)
  -> ChatTransport streams UIMessage chunks back to FlowAgentTrace.vue
```

- **Reasoning / acting loop.** `Agent.stream` with `stopWhen: stepCountIs(...)`
  lets the model call a tool, read its result, and decide the next step. The
  system prompt (`src/agent/flowSystemPrompt.ts`) requires inspect -> act ->
  observe -> final answer and forbids finishing with prose only.
- **cad-agent-core reuse.** `createDocManagerSession` + `withViewerDefaults`
  build the live viewer session; `createCadToolCatalog` supplies
  `execute_cad_script` (the same catalog `cad-agent-plugin` uses) mapped onto
  the AI SDK `tool()` format, including JSON tool output normalisation.
  Screenshot capture is disabled in this read-only showcase.
- **Tool output normalisation.** Every `flow_*` tool uses the shared
  `toModelOutput` from `src/core/toolOutput.ts`, which JSON-round-trips the
  result. The SDK re-validates the transcript as `ModelMessage[]` on the next
  turn; a nested `undefined` in a cached tool result (e.g. an absent
  `instruction`) would otherwise fail that check with "Invalid prompt: The
  messages must be a ModelMessage[]" on the first follow-up.
- **Task-completion guard.** A one-shot guard (`startTask(text, tool)`) is
  consumed by the transport. If a task turn ends without its required `flow_*`
  tool, the transport appends a feedback user message and streams another agent
  round (up to 3), so a task cannot silently "end at once". Follow-up questions
  have no guard and run a single conversational round.
- **Result plumbing.** Task tools cache the structured `FlowResult` (no table
  UI), the agent's final prose is published as the text result / AI summary,
  and generated files are downloaded. `flow_export_excel` reads that cache and
  writes an `.xlsx` workbook only on explicit user request; the system prompt
  forbids calling it (or offering JSON / Markdown) otherwise. The optional
  `layout` argument selects 'table' (default: header + one row per record) or
  'attribute-value' (transposes a single-row result into two localized columns,
  attribute name / value); a multi-row result rejects the latter with a
  descriptive error before any download, and the agent explains the limitation
  and offers the default layout. Sheet construction is the pure
  `src/core/excelLayout.ts` module; the one-shot export latch caches only
  successful downloads, so a failed layout can be retried in the same turn.
  An export latch scoped to one agent turn makes the tool idempotent, so a
  model calling it twice while reasoning cannot produce two downloaded
  workbooks.
- **Live generation preview.** `FlowAgentRuntime.reportGeneration` publishes
  `FlowGenerationState` (`src/core/generation.ts`) to the Vue app. The
  `flow_restore_image` tool passes a `resolveSession` callback into
  `flowRestoreDrawing` → `restoreDrawingFromImage`; `src/viewer.ts` opens the
  blank writable document (`openGeneratedDrawing` via the shared `newDrawing`
  hook), re-docks the host on tab switches and frames the result
  (`zoomGeneratedDrawing`). The app opens the panel on the generated-drawing
  tab before the agent turn and renders stage, entity count / total and a
  progress bar in a status pill (plus the failure reason on error).
  - **Shared `cad.redraw` agent (`src/core/redrawAgent.ts`).** Generation no
    longer asks a vision model for one throwaway script with a reduced spec
    vocabulary. It runs the same tool-calling agent as `cad-agent-plugin`:
    `CAD_AGENT_SYSTEM_PROMPT` (with `CAD_SCRIPT_API_SUMMARY` +
    `CAD_REDRAW_SPEC_SUMMARY`), the `cad-agent-core` tool catalog bound to the
    writable session, up to 50 model/tool steps, and multimodal tool results
    (screenshots + compare overlays). The prompt / redraw hints are shared from
    `cad-agent-core/src/prompt/` so both hosts cannot drift; cad-flow uses the
    batch variant of the hint (no interactive user → no FRAME GATE question,
    frame preference stated up front). The attached image is registered with
    `acapSetRedrawReferenceImages`, enabling `cad.redraw.compare`, and cleared
    in a `finally`. The agent therefore analyzes, calibrates, builds a spec
    with real `linear_dimension` / `diameter_dimension` / `text` / `leader`
    entities, then iterates validate → draw → inspect → compare → fix. This is
    slower than the old single vision call but reproduces legible text and
    true annotation entities.
  - **Result extraction (`src/core/imageRestore.ts`).** After the agent loop
    resolves, the session's database is re-read, the model-space entity count is
    verified (an empty drawing is a descriptive error, never an empty DXF) and
    `dxfOut` produces the download. `entityAppended` events drive the live
    canvas and status pill throughout the loop, so lines / dimensions appear
    as the agent draws them; `zoomToFitDrawing` frames the final result.
    Aborting the turn cancels the agent loop, and a read-only / missing live
    document still falls back to a headless writable session.
- **Trace rendering.** `FlowAgentTrace.vue` renders reasoning, text, and every
  tool call with input/output only. Conversation controls live outside the panel: the
  composer's icon button starts a turn and becomes Stop (with a rotating outer
  arc) while streaming, and a New conversation icon button appears in the
  header once the conversation has started and stopped.

## 4. Milestones

- **P1 Skeleton** — scaffold the single package + root scripts (`dev:flow`);
  confirmed title, tabs, composer, task bar and settings page working (cards
  visible, settings reused).
- **P2 Drawing panel** — attachment chips (one per file), panel open on attach
  controlled by the General auto-open option (default on), tabbed DWG/DXF
  viewing with MDI session switching,
  right-hand viewer, read-only toolbar, LLM-not-configured gate (no task runs).
- **P3 Info extraction** — port the four engine tasks into `src/core/`, inline
  parameter prompts in the composer, plain-text results + opt-in Excel export
  - unit tests.
- **P4 Other tabs** — image-to-drawing generation plus PDF / HTML / PNG
  conversion, using the existing cores and renderer.
- **P5 Polish** — seven-locale i18n, E2E, convention-pack localStorage, docs
  and changeset.

## 5. Appendix: decision log

The confirmed decisions and their technical implications are recorded in §3.0;
this section is intentionally empty of open questions.
