import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  type Ref,
  ref,
  shallowRef,
  watch
} from 'vue'

import { capAttachments, FLOW_MAX_ATTACHMENTS } from '../core/fileLimits.js'
import type { FlowGenerationState } from '../core/generation.js'
import type { FlowResult } from '../core/runner.js'
import { flowT } from '../i18n/index.js'
import { flowAutoOpenPanel } from '../preferences.js'
import {
  closeDrawing,
  dockViewer,
  forgetDrawing,
  GENERATED_DRAWING_KEY,
  openGeneratedDrawing,
  releaseContainer,
  showDrawing,
  zoomGeneratedDrawing
} from '../viewer.js'

const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|bmp|gif)$/i
const CAD_EXTENSIONS = /\.(dwg|dxf)$/i

function isImageFile(fileName: string): boolean {
  return IMAGE_EXTENSIONS.test(fileName)
}

function isSupportedFile(fileName: string): boolean {
  return CAD_EXTENSIONS.test(fileName) || isImageFile(fileName)
}

/** One composer attachment; every CAD file owns a tab in the right panel. */
export interface FlowAttachment {
  id: string
  file: File
  bytes: ArrayBuffer
  isImage: boolean
  /** Object URL for image attachments, empty for CAD files. */
  previewUrl: string
}

/** Attachment shape consumed by the agent tools. */
export interface FlowAttachedFile {
  key: string
  file: File
  bytes: ArrayBuffer
  isImage: boolean
}

/** Tabs of the right-hand panel: one per attachment plus the generated drawing. */
export interface ViewerTab {
  id: string
  label: string
  kind: 'image' | 'drawing'
}

export interface UseFlowAttachmentsOptions {
  /** Composer error line; attachment failures are reported here. */
  error: Ref<string>
  /** Cached result; cleared when the attachment set changes. */
  result: Ref<FlowResult | null>
  /** Shared generation progress, also used to reframe a finished drawing. */
  generation: Ref<FlowGenerationState | null>
  /** Reset fullscreen when the panel closes. */
  viewerFullscreen: Ref<boolean>
  /** Resizes the canvas after a tab switch without waiting for the observer. */
  scheduleViewResize: () => void
}

/**
 * Owns the composer's attachment list and the right-hand panel: file picking,
 * tabs, MDI document activation, and the tab overflow menu. Keeping this state
 * in one composable lets the app component focus on the task/chat flow.
 */
export function useFlowAttachments(options: UseFlowAttachmentsOptions) {
  const { error, result, generation, viewerFullscreen, scheduleViewResize } =
    options

  const attachments = shallowRef<FlowAttachment[]>([])
  let nextAttachmentId = 1

  const viewerOpen = ref(false)
  const viewerHost = ref<HTMLElement | null>(null)
  const activeViewerTab = ref<string | null>(null)
  /** True once a blank / generated document exists in the live viewer. */
  const generatedDrawing = ref(false)

  /** Anything the panel could show: an attachment or a generated drawing. */
  const canOpenViewer = computed(() => viewerTabs.value.length > 0)
  /** A finished / in-progress generated drawing is hidden behind the toggle. */
  const hasHiddenDrawing = computed(
    () => !viewerOpen.value && generatedDrawing.value
  )

  /** Tabs the panel offers: one per attachment, plus the generated drawing. */
  const viewerTabs = computed<ViewerTab[]>(() => {
    const available: ViewerTab[] = attachments.value.map(item => ({
      id: item.id,
      label: item.file.name,
      kind: item.isImage ? 'image' : 'drawing'
    }))
    if (generatedDrawing.value) {
      available.push({
        id: GENERATED_DRAWING_KEY,
        label: flowT('viewerTabGenerated'),
        kind: 'drawing'
      })
    }
    return available
  })

  const activeTabInfo = computed(
    () => viewerTabs.value.find(tab => tab.id === activeViewerTab.value) ?? null
  )
  /** Last tab that pointed at a real attachment (generated tab has none). */
  const lastAttachmentId = ref<string | null>(null)

  watch(activeViewerTab, id => {
    if (id && attachments.value.some(item => item.id === id)) {
      lastAttachmentId.value = id
    }
  })

  /**
   * Attachment the agent acts on. The generated-drawing tab has no attachment
   * of its own, so keep the last selected file as the task target — that is the
   * source image while "Restore Drawing from Image" draws into its own tab.
   */
  const activeAttachment = computed(() => {
    const current = attachments.value.find(
      item => item.id === activeViewerTab.value
    )
    if (current) return current
    return (
      attachments.value.find(item => item.id === lastAttachmentId.value) ?? null
    )
  })
  const activeImageUrl = computed(
    () => activeAttachment.value?.previewUrl ?? ''
  )
  const viewerName = computed(() => activeTabInfo.value?.label ?? '')

  function toAttachedFile(item: FlowAttachment): FlowAttachedFile {
    return {
      key: item.id,
      file: item.file,
      bytes: item.bytes,
      isImage: item.isImage
    }
  }

  /** Adds files from the picker / drop; every supported file gets its own tab. */
  async function attachFiles(pickedFiles: File[]): Promise<void> {
    const valid = pickedFiles.filter(item => isSupportedFile(item.name))
    if (!valid.length) return
    const { accepted, skipped } = capAttachments(
      attachments.value.length,
      valid
    )
    if (!accepted.length) {
      error.value = flowT('maxFiles', { count: FLOW_MAX_ATTACHMENTS })
      return
    }
    const added: FlowAttachment[] = []
    try {
      for (const picked of accepted) {
        const isImage = isImageFile(picked.name)
        const bytes = await picked.arrayBuffer()
        // Create the URL only after the bytes are in hand: a failed read must
        // not leave an unreleased object URL behind.
        const previewUrl = isImage ? URL.createObjectURL(picked) : ''
        added.push({
          id: `file-${nextAttachmentId++}`,
          file: picked,
          bytes,
          isImage,
          previewUrl
        })
      }
    } catch (e) {
      for (const item of added) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      }
      error.value = flowT('errorPrefix') + (e as Error).message
      return
    }
    attachments.value = [...attachments.value, ...added]
    // Each file becomes its own tab and the newest one is active, so it is the
    // task's target drawing. Whether the panel actually appears is a General
    // preference; with it off the user opens the preview explicitly and lands
    // on that same newest tab.
    if (flowAutoOpenPanel.value) viewerOpen.value = true
    activeViewerTab.value = added[added.length - 1]!.id
    error.value = skipped
      ? flowT('maxFiles', { count: FLOW_MAX_ATTACHMENTS })
      : ''
  }

  function onFileInputChange(event: Event): void {
    const input = event.target as HTMLInputElement
    void attachFiles(Array.from(input.files ?? []))
    input.value = ''
  }

  /** Files dropped onto the composer join the same tab list as picked files. */
  const droppingFiles = ref(false)

  function onComposerDrop(event: DragEvent): void {
    droppingFiles.value = false
    void attachFiles(Array.from(event.dataTransfer?.files ?? []))
  }

  function onComposerDragOver(event: DragEvent): void {
    event.preventDefault()
    droppingFiles.value = true
  }

  function onComposerDragLeave(event: DragEvent): void {
    const target = event.currentTarget as HTMLElement
    const next = event.relatedTarget as Node | null
    if (!next || !target.contains(next)) droppingFiles.value = false
  }

  /** Removes one attachment and its tab, keeping the other tabs open. */
  async function removeAttachment(id: string): Promise<void> {
    const index = attachments.value.findIndex(item => item.id === id)
    if (index < 0) return
    const removed = attachments.value[index]!
    if (removed.previewUrl) URL.revokeObjectURL(removed.previewUrl)
    attachments.value = attachments.value.filter(item => item.id !== id)
    await closeDrawing(id)
    if (activeViewerTab.value === id) {
      const tabs = viewerTabs.value
      activeViewerTab.value = tabs[Math.min(index, tabs.length - 1)]?.id ?? null
    }
    if (!viewerTabs.value.length) closeViewer()
    result.value = null
    error.value = ''
  }

  /** Drops every attachment and closes their documents. */
  async function clearAllAttachments(): Promise<void> {
    for (const item of attachments.value) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
    }
    attachments.value = []
    closeViewer()
    activeViewerTab.value = null
    generatedDrawing.value = false
    generation.value = null
    result.value = null
    error.value = ''
    await forgetDrawing()
  }

  // The panel can also be closed by clearing all attachments.
  watch(viewerOpen, open => {
    if (!open) viewerFullscreen.value = false
  })

  // A tab can disappear when its attachment is removed; keep the selection valid.
  watch(viewerTabs, tabs => {
    if (
      activeViewerTab.value &&
      !tabs.some(tab => tab.id === activeViewerTab.value)
    ) {
      activeViewerTab.value = tabs[0]?.id ?? null
    } else if (!activeViewerTab.value && tabs.length) {
      activeViewerTab.value = tabs[0]!.id
    }
  })

  /** Guards against overlapping async tab switches landing out of order. */
  let activeTabRequest = 0

  /**
   * The viewer host lives in the drawing tabs. When a CAD tab becomes visible
   * its document has to be opened (once) or activated in the doc manager's MDI
   * session list, then the canvas re-synced to the newly visible container.
   */
  async function activateActiveTab(): Promise<void> {
    const request = ++activeTabRequest
    const tab = activeViewerTab.value
    if (!viewerOpen.value || !tab) return
    const info = viewerTabs.value.find(item => item.id === tab)
    if (!info || info.kind !== 'drawing') return
    await nextTick()
    const container = viewerHost.value
    if (!container || request !== activeTabRequest) return
    try {
      if (tab === GENERATED_DRAWING_KEY) {
        await dockViewer(container)
        // A drawing finished while the panel was closed was framed against the
        // parked off-screen host; frame it again against the real panel size.
        if (generation.value?.phase === 'done') zoomGeneratedDrawing()
      } else {
        const item = attachments.value.find(a => a.id === tab)
        if (item && !item.isImage) {
          await showDrawing(container, item.id, item.file.name, item.bytes)
        } else {
          await dockViewer(container)
        }
      }
      if (request !== activeTabRequest) return
      scheduleViewResize()
    } catch (e) {
      if (request === activeTabRequest) {
        error.value = flowT('errorPrefix') + (e as Error).message
      }
    }
  }

  watch([activeViewerTab, viewerOpen], () => {
    void activateActiveTab()
  })

  /** Waits until the panel (mounted with v-if) has laid out its host element. */
  async function waitForViewerHost(): Promise<HTMLElement | null> {
    await nextTick()
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    return viewerHost.value
  }

  /** Opens the right-hand panel, keeping (or restoring) the selected tab. */
  function openViewer(tab?: string): void {
    if (!canOpenViewer.value) return
    viewerOpen.value = true
    const requested =
      tab ??
      activeViewerTab.value ??
      (generatedDrawing.value
        ? GENERATED_DRAWING_KEY
        : (viewerTabs.value[0]?.id ?? null))
    activeViewerTab.value = viewerTabs.value.some(item => item.id === requested)
      ? requested
      : (viewerTabs.value[0]?.id ?? null)
    error.value = ''
  }

  function selectViewerTab(tab: string): void {
    activeViewerTab.value = tab
  }

  /**
   * The tab strip shares the header row with the actions. When the tabs do not
   * fit, a "..." button (left of fullscreen) opens a dropdown of every tab so
   * the user can switch to one that is currently scrolled out of view.
   */
  const viewerTabsStrip = ref<HTMLElement | null>(null)
  const tabsMenuWrap = ref<HTMLElement | null>(null)
  const tabsOverflow = ref(false)
  const tabsMenuOpen = ref(false)
  let tabsStripObserver: ResizeObserver | null = null

  /** Measures whether the strip needs the overflow menu after a layout change. */
  function measureTabsOverflow(): void {
    const strip = viewerTabsStrip.value
    if (!strip) {
      tabsOverflow.value = false
      return
    }
    tabsOverflow.value = strip.scrollWidth - strip.clientWidth > 1
    if (!tabsOverflow.value) tabsMenuOpen.value = false
  }

  watch(viewerTabs, () => void nextTick(measureTabsOverflow))

  watch(viewerTabsStrip, el => {
    tabsStripObserver?.disconnect()
    tabsStripObserver = null
    if (!el) {
      tabsOverflow.value = false
      tabsMenuOpen.value = false
      return
    }
    tabsStripObserver = new ResizeObserver(() => measureTabsOverflow())
    tabsStripObserver.observe(el)
    void nextTick(measureTabsOverflow)
  })

  /** Activates a tab from the overflow menu and scrolls it into view. */
  function selectTabFromMenu(id: string): void {
    selectViewerTab(id)
    tabsMenuOpen.value = false
    void nextTick(() => {
      const strip = viewerTabsStrip.value
      const el = strip?.querySelector<HTMLElement>(
        `[data-tab-id="${CSS.escape(id)}"]`
      )
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      measureTabsOverflow()
    })
  }

  function onDocumentPointerDown(event: PointerEvent): void {
    if (!tabsMenuOpen.value) return
    if (tabsMenuWrap.value?.contains(event.target as Node)) return
    tabsMenuOpen.value = false
  }

  function onTabsMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && tabsMenuOpen.value) tabsMenuOpen.value = false
  }

  onMounted(() => {
    document.addEventListener('pointerdown', onDocumentPointerDown)
    window.addEventListener('keydown', onTabsMenuKeydown)
  })

  onBeforeUnmount(() => {
    tabsStripObserver?.disconnect()
    document.removeEventListener('pointerdown', onDocumentPointerDown)
    window.removeEventListener('keydown', onTabsMenuKeydown)
    void clearAllAttachments()
  })

  /** Removes the tab's attachment; the generated drawing has no close control. */
  function closeViewerTab(id: string): void {
    if (id !== GENERATED_DRAWING_KEY) void removeAttachment(id)
  }

  /**
   * Generation is a visual process: open the panel on the drawing tab and give
   * the restore agent a blank writable document to draw into. Entity events
   * from that document render the intermediate entities on the canvas.
   */
  async function prepareGeneration(): Promise<void> {
    generation.value = { phase: 'preparing', entityCount: 0 }
    viewerOpen.value = true
    // Reveal the drawing tab first so the canvas has a real size when the
    // viewer is created and the blank document is opened.
    generatedDrawing.value = true
    activeViewerTab.value = GENERATED_DRAWING_KEY
    const container = await waitForViewerHost()
    if (!container) throw new Error('The drawing panel is not ready')
    try {
      // A wedged viewer open must not block the agent from running the task.
      await Promise.race([
        openGeneratedDrawing(container),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error('Viewer setup timed out')), 15_000)
        )
      ])
    } catch (e) {
      generatedDrawing.value = false
      throw e
    }
    error.value = ''
  }

  function closeViewer(): void {
    if (viewerHost.value) releaseContainer(viewerHost.value)
    viewerOpen.value = false
    // Keep the selected tab: reopening the panel returns to the same drawing,
    // and the agent keeps targeting that file while the panel is hidden.
  }

  /**
   * Persistent way back into the panel. Closing the panel with its own × must
   * never strand the user: the header toggle stays available and re-docks the
   * existing viewer (the generated drawing is kept by the doc manager).
   */
  function toggleViewer(): void {
    if (viewerOpen.value) closeViewer()
    else openViewer()
  }

  return {
    attachments,
    viewerOpen,
    viewerHost,
    activeViewerTab,
    generatedDrawing,
    viewerTabs,
    activeTabInfo,
    activeAttachment,
    activeImageUrl,
    viewerName,
    canOpenViewer,
    hasHiddenDrawing,
    droppingFiles,
    toAttachedFile,
    attachFiles,
    onFileInputChange,
    onComposerDrop,
    onComposerDragOver,
    onComposerDragLeave,
    removeAttachment,
    clearAllAttachments,
    activateActiveTab,
    prepareGeneration,
    openViewer,
    selectViewerTab,
    closeViewerTab,
    closeViewer,
    toggleViewer,
    viewerTabsStrip,
    tabsMenuWrap,
    tabsOverflow,
    tabsMenuOpen,
    measureTabsOverflow,
    selectTabFromMenu
  }
}
