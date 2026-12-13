import {
  type CadSession,
  CadSessionOpenMode,
  createDatabaseSession,
  createDocManagerSession,
  withViewerDefaults
} from '@mlightcad/cad-agent-core'
import type {
  AcApDocManager,
  AcApDocument,
  AcApSimpleUiChrome
} from '@mlightcad/cad-simple-viewer'
import { AcDbDatabase } from '@mlightcad/data-model'

type ViewerModule = typeof import('@mlightcad/cad-simple-viewer')

/** Title hint for the blank document used while generating a drawing. */
const GENERATED_DOCUMENT_NAME = 'generated-drawing.dxf'

let viewerModule: ViewerModule | null = null
let manager: AcApDocManager | null = null
/** Single-flight init: the panel watcher and generation can both ask at once. */
let managerPromise: Promise<AcApDocManager> | null = null
let host: HTMLDivElement | null = null
let generatedDocument = false
/** Identity of the scratch document, so a replaced curDocument is detected. */
let generatedDoc: AcApDocument | null = null

// Keep the canvas off-screen but laid out at a real size when the preview
// panel is closed, so headless open/parse has a valid drawing surface.
const HOST_PARKED =
  'position:fixed;left:-10000px;top:0;width:1000px;height:800px;overflow:hidden'
const HOST_DOCKED = 'position:absolute;inset:0;overflow:hidden'

/** Loads the viewer runtime lazily so the home page stays light. */
async function viewer(): Promise<ViewerModule> {
  if (!viewerModule) {
    viewerModule = await import('@mlightcad/cad-simple-viewer')
  }
  return viewerModule
}

function isDwg(fileName: string): boolean {
  return fileName.toLowerCase().endsWith('.dwg')
}

/**
 * Creates the viewer host. When `container` is given the host is docked inside
 * it right away, so `createInstance` measures the real panel size; otherwise it
 * is parked off-screen for headless document parsing.
 */
function createHost(container?: HTMLElement): HTMLDivElement {
  const el = document.createElement('div')
  el.classList.add('cad-flow-viewer')
  el.style.cssText = container ? HOST_DOCKED : HOST_PARKED
  ;(container ?? document.body).appendChild(el)
  if (!document.getElementById('cad-flow-viewer-style')) {
    const style = document.createElement('style')
    style.id = 'cad-flow-viewer-style'
    style.textContent =
      '.cad-flow-viewer .ml-ui-shortcut-toolbar-shell{display:none!important}'
    document.head.appendChild(style)
  }
  return el
}

/** Moves the existing host into `container` (no-op when already docked there). */
function dockHost(container: HTMLElement): void {
  if (!host || host.parentElement === container) return
  host.style.cssText = HOST_DOCKED
  container.appendChild(host)
}

/** Re-syncs the renderer to the host's current size without waiting for the debounced ResizeObserver. */
function syncViewSize(docs: AcApDocManager): void {
  const view = docs.curView as unknown as { onWindowResize?: () => void }
  view.onWindowResize?.()
}

async function ensureManager(container?: HTMLElement): Promise<AcApDocManager> {
  if (!manager && !managerPromise) {
    managerPromise = createManager(container).finally(() => {
      managerPromise = null
    })
  }
  const docs = manager ?? (await managerPromise!)
  if (container) {
    dockHost(container)
    syncViewSize(docs)
  }
  return docs
}

/** Creates the manager exactly once; the first caller's container wins. */
async function createManager(container?: HTMLElement): Promise<AcApDocManager> {
  const mod = await viewer()
  host = createHost(container)

  // Cad-flow only views drawings; hide editing chrome before createInstance
  // mounts it so it never flashes on screen.
  mod.AcApSettingManager.instance.apply(
    { isShowCommandLine: false, isShowShortCutToolbar: false },
    { persist: false }
  )

  mod.AcApSettingManager.configure({
    storageKey: 'mlightcad.settings.cad-flow'
  })

  const created = mod.AcApDocManager.createInstance({
    container: host,
    autoResize: true,
    useMainThreadDraw: true,
    notificationCenter: false,
    disableExport: true,
    openDocumentDefaults: { mode: mod.AcEdOpenMode.Read },
    webworkerFileUrls: {
      mtextRender: `./workers/${mod.MTEXT_RENDERER_WORKER_FILE}`
    }
  })
  if (!created) throw new Error('The CAD viewer could not be created.')
  manager = created
  return manager
}

async function ensureDwgSupport(): Promise<void> {
  const mod = await viewer()
  const { AcDbDatabaseConverterManager, AcDbFileType } =
    await import('@mlightcad/data-model')
  const { AcDbLibreDwgConverter } =
    await import('@mlightcad/libredwg-converter')
  AcDbDatabaseConverterManager.instance.register(
    AcDbFileType.DWG,
    new AcDbLibreDwgConverter({
      convertByEntityType: false,
      useWorker: true,
      parserWorkerUrl: `./workers/${mod.LIBREDWG_PARSER_WORKER_FILE}`
    })
  )
}

/**
 * Opens `fileName` as the current document and returns its database.
 *
 * The doc manager owns its own host, so this works even when the drawing
 * preview panel is closed — extraction and conversion only need the parsed
 * database, not a visible canvas. A missing manager is created with a parked
 * off-screen host; `showDrawing` docks the host before the manager exists when
 * the preview panel is being shown.
 */
export async function ensureDatabase(
  fileName: string,
  bytes: ArrayBuffer
): Promise<import('@mlightcad/data-model').AcDbDatabase> {
  if (isDwg(fileName)) await ensureDwgSupport()
  const docs = await ensureManager()
  const current = docs.curDocument
  // The generated drawing is a scratch document, never the attached file.
  if (current && !generatedDocument && current.fileName === fileName) {
    return current.database
  }
  const previous = docs.documents.slice()
  const opened = await docs.openDocument(fileName, bytes, {
    mode: (await viewer()).AcEdOpenMode.Read
  })
  if (!opened || !docs.curDocument) {
    throw new Error(
      docs.curDocument?.database?.lastOpenError?.message ??
        'Could not open drawing'
    )
  }
  for (const doc of previous) {
    if (doc !== docs.curDocument) await docs.closeDocument(doc)
  }
  return docs.curDocument.database
}

/** Shows one drawing in `container`, replacing any previously shown drawing. */
export async function showDrawing(
  container: HTMLElement,
  fileName: string,
  bytes: ArrayBuffer
): Promise<void> {
  // Create (and dock) the host BEFORE the document manager exists: on the very
  // first open the manager is lazy, so docking only afterwards would leave its
  // canvas parked off-screen and the panel blank.
  const docs = await ensureManager(container)
  await ensureDatabase(fileName, bytes)
  // Showing an attached drawing replaces the scratch generated document.
  generatedDocument = false
  generatedDoc = null
  syncViewSize(docs)
}

/**
 * Re-syncs the renderer after the panel's size changed without waiting for
 * the debounced ResizeObserver (dragging the splitter, toggling fullscreen).
 */
export function resizeDrawingView(): void {
  if (manager) syncViewSize(manager)
}

/**
 * Docks the existing viewer host into `container` (creating the manager when
 * needed) and re-syncs the canvas to its new size. Used when a panel tab that
 * contains the canvas becomes visible again.
 */
export async function dockViewer(container?: HTMLElement): Promise<void> {
  const docs = await ensureManager(container)
  syncViewSize(docs)
}

/** Frames all geometry after a drawing finished being generated. */
export function zoomGeneratedDrawing(): void {
  manager?.curView?.zoomToFitDrawing()
}

/**
 * Opens a blank, writable document in the live viewer so generation scripts
 * draw into the visible canvas. `entityAppended` events then reach the renderer
 * one entity at a time, which is what makes the intermediate entities visible.
 *
 * Document creation goes through the shared `CadSession.newDrawing` hook from
 * `cad-agent-core`; `template: false` picks the offline blank-DXF path instead
 * of fetching the ISO template from the CDN.
 */
export async function openGeneratedDrawing(
  container?: HTMLElement
): Promise<AcDbDatabase> {
  const docs = await ensureManager(container)
  const session = withViewerDefaults(createDocManagerSession())
  if (!session.newDrawing) {
    throw new Error('The viewer cannot create a drawing')
  }
  const previous = docs.documents.slice()
  await session.newDrawing({
    title: GENERATED_DOCUMENT_NAME,
    template: false
  })
  const doc = docs.curDocument
  if (!doc || doc.openMode !== CadSessionOpenMode.Write) {
    throw new Error('The generated drawing could not be created')
  }
  generatedDocument = true
  generatedDoc = doc
  for (const stale of previous) {
    if (stale !== doc) await docs.closeDocument(stale)
  }
  syncViewSize(docs)
  return doc.database
}

/** Upper bound for viewer setup; a stuck open queue must not hang the tool. */
const GENERATION_SETUP_TIMEOUT_MS = 15_000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) =>
      setTimeout(() => reject(new Error('Viewer setup timed out')), ms)
    )
  ])
}

/** Whether `docs` currently owns the blank generated document in Write mode. */
function isGeneratedWritable(docs: AcApDocManager): boolean {
  const doc = docs.curDocument
  return (
    generatedDocument &&
    !!doc &&
    doc === generatedDoc &&
    doc.openMode === CadSessionOpenMode.Write
  )
}

/**
 * Returns a session that is guaranteed to expose a writable document, so
 * `cad.redraw.draw` never fails with `read_only` / `no_document`.
 *
 * Normally this binds the restore agent to the live viewer (intermediate
 * entities appear on the canvas). `force` starts a fresh blank document, which
 * also makes a retried `flow_restore_image` start clean instead of drawing on
 * top of the previous attempt. If the viewer cannot be initialized at all —
 * WebGL unavailable, worker assets missing, open queue stuck — the DXF is
 * still produced by a headless session; only the live preview is lost.
 */
export async function ensureGenerationSession(
  container?: HTMLElement,
  force = false
): Promise<CadSession> {
  try {
    const docs = await withTimeout(
      ensureManager(container),
      GENERATION_SETUP_TIMEOUT_MS
    )
    if (force || !isGeneratedWritable(docs)) {
      await withTimeout(
        openGeneratedDrawing(container),
        GENERATION_SETUP_TIMEOUT_MS
      )
    }
    const session = withViewerDefaults(createDocManagerSession())
    if (session.getDocument()?.openMode !== CadSessionOpenMode.Write) {
      throw new Error('The generated drawing is not writable')
    }
    return session
  } catch {
    return createDatabaseSession(new AcDbDatabase(), {
      title: GENERATED_DOCUMENT_NAME,
      openMode: CadSessionOpenMode.Write
    })
  }
}

/**
 * Session bound to the live document manager, with a stable headless scratch
 * document as a fallback while the viewer has no document at all. Scripts run
 * through this session mutate the visible document, and `acapRunDatabaseEdit`
 * notifies the UI; the fallback keeps `execute_cad_script` usable for inspection
 * instead of failing with `no_document` before the viewer is ready.
 */
export function liveCadSession(): CadSession {
  const live = withViewerDefaults(createDocManagerSession())
  const scratch = createDatabaseSession(new AcDbDatabase(), {
    title: GENERATED_DOCUMENT_NAME,
    openMode: CadSessionOpenMode.Write
  })
  return {
    getDocument: () => live.getDocument() ?? scratch.getDocument(),
    getView: () => (live.getDocument() ? live.getView() : scratch.getView()),
    runEdit: live.runEdit,
    newDrawing: live.newDrawing,
    capturePreview: live.capturePreview,
    exportPdf: live.exportPdf,
    exportHtml: live.exportHtml,
    redrawRaster: live.redrawRaster
  }
}

/** Detaches the viewer host; the loaded drawing stays in the manager. */
export function releaseContainer(container: HTMLElement): void {
  if (host && host.parentElement === container) {
    host.style.cssText = HOST_PARKED
    document.body.appendChild(host)
  }
}

/** Closes loaded drawings so the next attachment is always parsed afresh. */
export async function forgetDrawing(): Promise<void> {
  if (!manager) return
  for (const doc of manager.documents.slice()) {
    await manager.closeDocument(doc)
  }
  generatedDocument = false
  generatedDoc = null
}

/** Returns the current document manager, if the viewer has been initialized. */
export function currentManager(): AcApDocManager | null {
  return manager
}

/** Returns the canvas backing the loaded drawing, even if the panel is closed. */
export function drawingCanvas(): HTMLCanvasElement | null {
  return (host?.querySelector('canvas') as HTMLCanvasElement | null) ?? null
}

/** Returns the simple-UI plugin, if available. */
export function simpleUi(): AcApSimpleUiChrome | null {
  return manager?.simpleUi ?? null
}
