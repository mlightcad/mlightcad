import {
  type CadSession,
  CadSessionOpenMode,
  createDatabaseSession,
  createDocManagerSession,
  withViewerDefaults
} from '@mlightcad/cad-agent-core'
import type {
  AcApDocManager,
  AcApDocument
} from '@mlightcad/cad-simple-viewer'
import { AcDbDatabase } from '@mlightcad/data-model'

type ViewerModule = typeof import('@mlightcad/cad-simple-viewer')

/** Title hint for the blank document used while generating a drawing. */
const GENERATED_DOCUMENT_NAME = 'generated-drawing.dxf'
/** Tab id of the scratch document used by image-to-drawing generation. */
export const GENERATED_DRAWING_KEY = 'generated'

let viewerModule: ViewerModule | null = null
let manager: AcApDocManager | null = null
/** Single-flight init: the panel watcher and generation can both ask at once. */
let managerPromise: Promise<AcApDocManager> | null = null
let host: HTMLDivElement | null = null
let generatedDocument = false
/** Identity of the scratch document, so a replaced curDocument is detected. */
let generatedDoc: AcApDocument | null = null
/**
 * Documents opened for each cad-flow panel tab, keyed by tab id. The doc
 * manager is MDI: every open file owns a session, and `activateDocument`
 * switches the shared canvas between them.
 */
const documents = new Map<string, AcApDocument>()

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
 * Serializes document opens / activations / closes so rapid tab switches land
 * in the order the user made them, leaving the last selected tab active.
 * `AcApDocManager` only serializes opens, not `activateDocument`.
 */
let documentQueue: Promise<unknown> = Promise.resolve()

function enqueueDocument<T>(work: () => Promise<T>): Promise<T> {
  const result = documentQueue.then(work, work)
  documentQueue = result.catch(() => undefined)
  return result
}

/**
 * Makes the drawing behind tab `key` the current document and returns its
 * database, opening it from `bytes` on first use.
 *
 * Documents are never closed when another tab is opened: the doc manager's MDI
 * sessions keep every attached drawing parsed, so switching tabs is a cheap
 * `activateDocument` instead of a full re-read. The manager owns its own host,
 * so this works even while the preview panel is closed — extraction and
 * conversion only need the parsed database, not a visible canvas.
 */
export function ensureDatabase(
  key: string,
  fileName: string,
  bytes: ArrayBuffer
): Promise<import('@mlightcad/data-model').AcDbDatabase> {
  return enqueueDocument(() => ensureDatabaseNow(key, fileName, bytes))
}

async function ensureDatabaseNow(
  key: string,
  fileName: string,
  bytes: ArrayBuffer
): Promise<import('@mlightcad/data-model').AcDbDatabase> {
  if (isDwg(fileName)) await ensureDwgSupport()
  const docs = await ensureManager()
  const existing = documents.get(key)
  if (existing && docs.documents.includes(existing)) {
    if (docs.curDocument !== existing) await docs.activateDocument(existing)
    syncViewSize(docs)
    return existing.database
  }
  // A closed session leaves a stale entry; the next open replaces it.
  documents.delete(key)
  const opened = await docs.openDocument(fileName, bytes, {
    mode: (await viewer()).AcEdOpenMode.Read
  })
  const doc = docs.curDocument
  if (!opened || !doc) {
    throw new Error(
      doc?.database?.lastOpenError?.message ?? 'Could not open drawing'
    )
  }
  documents.set(key, doc)
  return doc.database
}

/**
 * Opens (or reopens) the drawing behind tab `key` in Write mode so
 * `execute_cad_script` can edit it. Read-only preview sessions are closed and
 * replaced; an already-writable document is only activated.
 */
export function ensureWritableDatabase(
  key: string,
  fileName: string,
  bytes: ArrayBuffer
): Promise<import('@mlightcad/data-model').AcDbDatabase> {
  return enqueueDocument(() => ensureWritableDatabaseNow(key, fileName, bytes))
}

async function ensureWritableDatabaseNow(
  key: string,
  fileName: string,
  bytes: ArrayBuffer
): Promise<import('@mlightcad/data-model').AcDbDatabase> {
  if (isDwg(fileName)) await ensureDwgSupport()
  const docs = await ensureManager()
  const mod = await viewer()
  const existing = documents.get(key)
  if (existing && docs.documents.includes(existing)) {
    if (existing.openMode === CadSessionOpenMode.Write) {
      if (docs.curDocument !== existing) await docs.activateDocument(existing)
      syncViewSize(docs)
      return existing.database
    }
    documents.delete(key)
    await docs.closeDocument(existing)
  } else {
    documents.delete(key)
  }
  const opened = await docs.openDocument(fileName, bytes, {
    mode: mod.AcEdOpenMode.Write
  })
  const doc = docs.curDocument
  if (!opened || !doc || doc.openMode !== CadSessionOpenMode.Write) {
    throw new Error(
      doc?.database?.lastOpenError?.message ??
        'Could not open drawing for editing'
    )
  }
  documents.set(key, doc)
  syncViewSize(docs)
  return doc.database
}

/** Shows the drawing behind tab `key` in `container` and activates it. */
export async function showDrawing(
  container: HTMLElement,
  key: string,
  fileName: string,
  bytes: ArrayBuffer
): Promise<void> {
  // Create (and dock) the host BEFORE the document manager exists: on the very
  // first open the manager is lazy, so docking only afterwards would leave its
  // canvas parked off-screen and the panel blank.
  const docs = await ensureManager(container)
  await ensureDatabase(key, fileName, bytes)
  syncViewSize(docs)
}

/** Closes the document owned by one tab; other tabs stay open. */
export function closeDrawing(key: string): Promise<void> {
  return enqueueDocument(() => closeDrawingNow(key))
}

async function closeDrawingNow(key: string): Promise<void> {
  const docs = manager
  const doc = documents.get(key)
  documents.delete(key)
  if (key === GENERATED_DRAWING_KEY) {
    generatedDocument = false
    generatedDoc = null
  }
  if (!docs || !doc || !docs.documents.includes(doc)) return
  await docs.closeDocument(doc)
  // Closing the last session replaces it with a fresh Untitled drawing, so
  // no cached entry can survive at that point.
  if (docs.documentCount === 1 && docs.curDocument.isReusableUntitled) {
    documents.clear()
    generatedDocument = false
    generatedDoc = null
  }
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
  if (manager && manager.curDocument === generatedDoc) {
    manager.curView?.zoomToFitDrawing()
  }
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
  // A retried generation replaces its own tab instead of piling up scratch
  // documents; attached drawings keep their sessions.
  const stale = documents.get(GENERATED_DRAWING_KEY)
  if (stale && docs.documents.includes(stale)) {
    documents.delete(GENERATED_DRAWING_KEY)
    generatedDocument = false
    generatedDoc = null
    await docs.closeDocument(stale)
  }
  const session = withViewerDefaults(createDocManagerSession())
  if (!session.newDrawing) {
    throw new Error('The viewer cannot create a drawing')
  }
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
  documents.set(GENERATED_DRAWING_KEY, doc)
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

/** Closes every tab's drawing, returning the manager to its blank Untitled. */
export function forgetDrawing(): Promise<void> {
  return enqueueDocument(forgetDrawingNow)
}

async function forgetDrawingNow(): Promise<void> {
  const docs = manager
  documents.clear()
  generatedDocument = false
  generatedDoc = null
  if (!docs) return
  for (const doc of docs.documents.slice()) {
    await docs.closeDocument(doc)
  }
}
