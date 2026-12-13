<script setup lang="ts">
import {
  type AcApLlmConfig,
  acapLlmCreateDefaultConfig,
  acapLlmResolveActiveSettings,
  type AcApLlmSettings
} from '@mlightcad/cad-llm-plugin'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch
} from 'vue'

import type { FlowAgentRuntime } from './agent/flowAgentRuntime.js'
import { expectedFlowTool } from './agent/flowTools.js'
import { useFlowChat } from './agent/useFlowChat.js'
import { useFlowViewerLayout } from './composables/useFlowViewerLayout.js'
import type { FlowGenerationState } from './core/generation.js'
import type { FlowResult } from './core/runner.js'
import { type FlowTask, type TabId, tasksForTab } from './core/tasks.js'
import FlowAgentTrace from './FlowAgentTrace.vue'
import FlowHeaderActions from './FlowHeaderActions.vue'
import { flowLocale, flowT, registerFlowI18n } from './i18n/index.js'
import type { FlowMessageKey } from './i18n/messages.js'
import { llmConfigured, openLlmSettings, subscribeLlmConfig } from './llm.js'
import { flowAutoOpenPanel } from './preferences.js'
import { initFlowTheme } from './theme.js'
import {
  closeDrawing,
  dockViewer,
  ensureDatabase,
  forgetDrawing,
  GENERATED_DRAWING_KEY,
  openGeneratedDrawing,
  releaseContainer,
  resizeDrawingView,
  showDrawing,
  zoomGeneratedDrawing
} from './viewer.js'

registerFlowI18n()

const tabs: Array<{ id: TabId; labelKey: FlowMessageKey }> = [
  { id: 'extraction', labelKey: 'tabExtraction' },
  { id: 'generation', labelKey: 'tabGeneration' },
  { id: 'conversion', labelKey: 'tabConversion' }
]

const activeTab = ref<TabId | null>(null)
const visibleTasks = computed(() =>
  activeTab.value ? tasksForTab(activeTab.value) : []
)
const activeTask = shallowRef<FlowTask | null>(null)
const paramValues = reactive<Record<string, string>>({})
/** Parameters of the active task that are currently visible in the composer. */
const visibleParams = computed(() => {
  const task = activeTask.value
  if (!task) return []
  return task.params.filter(param => {
    const condition = param.showWhen
    return (
      !condition || condition.values.includes(paramValues[condition.key] ?? '')
    )
  })
})
const prompt = ref('')
const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|bmp|gif)$/i
const CAD_EXTENSIONS = /\.(dwg|dxf)$/i

function isImageFile(fileName: string): boolean {
  return IMAGE_EXTENSIONS.test(fileName)
}

function isSupportedFile(fileName: string): boolean {
  return CAD_EXTENSIONS.test(fileName) || isImageFile(fileName)
}

/** One composer attachment; every CAD file owns a tab in the right panel. */
interface FlowAttachment {
  id: string
  file: File
  bytes: ArrayBuffer
  isImage: boolean
  /** Object URL for image attachments, empty for CAD files. */
  previewUrl: string
}

const attachments = shallowRef<FlowAttachment[]>([])
let nextAttachmentId = 1

/** Tabs of the right-hand panel: one per attachment plus the generated drawing. */
interface ViewerTab {
  id: string
  label: string
  kind: 'image' | 'drawing'
}

const viewerOpen = ref(false)
const viewerHost = ref<HTMLElement | null>(null)
const activeViewerTab = ref<string | null>(null)
/** True once a blank / generated document exists in the live viewer. */
const generatedDrawing = ref(false)
/** Live image-to-drawing generation progress, null outside that task. */
const generation = shallowRef<FlowGenerationState | null>(null)
const flowBody = ref<HTMLElement | null>(null)
const {
  viewerWidth,
  viewerFullscreen,
  draggingDivider,
  viewerStyle,
  scheduleViewResize,
  onDividerPointerDown,
  onDividerPointerMove,
  onDividerPointerUp,
  onDividerKeydown,
  toggleViewerFullscreen
} = useFlowViewerLayout(flowBody, resizeDrawingView)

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
const activeImageUrl = computed(() => activeAttachment.value?.previewUrl ?? '')
const viewerName = computed(() => activeTabInfo.value?.label ?? '')

/** Progress line shown above the canvas while a drawing is generated. */
const generationPhaseKey = computed<FlowMessageKey>(() => {
  switch (generation.value?.phase) {
    case 'preparing':
      return 'generationPreparing'
    case 'vision':
      return 'generationVision'
    case 'drawing':
      return 'generationDrawing'
    case 'done':
      return 'generationDone'
    case 'error':
      return 'generationFailed'
    default:
      return 'generationWaiting'
  }
})

const llmConfig = ref<AcApLlmConfig | null>(null)
const llmOk = computed(() =>
  llmConfig.value ? llmConfigured(llmConfig.value) : false
)
const activeSettings = computed<AcApLlmSettings>(() =>
  acapLlmResolveActiveSettings(llmConfig.value ?? acapLlmCreateDefaultConfig())
)
const error = ref('')
const result = shallowRef<FlowResult | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const outputHost = ref<HTMLElement | null>(null)
/** Follow the newest agent output unless the user scrolled up to read history. */
const followOutput = ref(true)

/**
 * Live state shared with the agent tools. Every getter is read at call time so
 * a new attachment, parameter edit or locale change is visible mid-loop.
 */
function toAttachedFile(item: FlowAttachment) {
  return {
    key: item.id,
    file: item.file,
    bytes: item.bytes,
    isImage: item.isImage
  }
}

const runtime: FlowAgentRuntime = {
  getAttached: () =>
    activeAttachment.value ? toAttachedFile(activeAttachment.value) : null,
  /** All attachments in tab order; task tools filter CAD files vs images. */
  getAttachedFiles: () => attachments.value.map(toAttachedFile),
  getParams: () => ({ ...paramValues }),
  getPrompt: () => prompt.value,
  getLocale: () => flowLocale.value,
  getDatabase: async () => {
    const item = activeAttachment.value
    if (!item || item.isImage) return null
    return ensureDatabase(item.id, item.file.name, item.bytes)
  },
  getViewerContainer: () => viewerHost.value,
  /** Caches the latest structured result for on-demand Excel export. */
  setResult: flowResult => {
    result.value = flowResult
  },
  getResult: () => result.value,
  onNarrative: text => {
    const current = result.value
    if (current && text.trim()) {
      result.value = { ...current, narrative: text.trim() }
    }
  },
  reportGeneration: state => {
    generation.value = state
    // If the panel could not be prepared up front, reveal the generated
    // drawing as soon as the restore tool reports its first entity.
    if (state.phase === 'drawing' && !generatedDrawing.value) {
      generatedDrawing.value = true
      viewerOpen.value = true
      activeViewerTab.value = GENERATED_DRAWING_KEY
    }
    if (state.phase === 'done') {
      zoomGeneratedDrawing()
      scheduleViewResize()
    }
  }
}

const { chat, resetChat, startTask, askFollowup } = useFlowChat(() => ({
  settings: activeSettings.value,
  runtime
}))

const chatMessages = computed(() => chat.value.messages)
const chatError = computed(() => chat.value.error)
const busy = computed(
  () => chat.value.status === 'submitted' || chat.value.status === 'streaming'
)
/**
 * Welcome state until the first turn starts: the composer sits right under the
 * title. Afterwards the header collapses and the composer is pinned at the
 * bottom like a regular chat app, leaving the whole center to the transcript.
 */
const chatStarted = computed(
  () => chatMessages.value.length > 0 || result.value !== null
)

// The title / tab picker belongs to the welcome screen only. Once a turn is
// running the header collapses to the icon actions and the task bar closes.
watch(chatStarted, started => {
  if (started) activeTab.value = null
})

function onOutputScroll(): void {
  const element = outputHost.value
  if (!element) return
  followOutput.value =
    element.scrollHeight - element.scrollTop - element.clientHeight < 48
}

function scrollToLatest(): void {
  const element = outputHost.value
  if (element) element.scrollTop = element.scrollHeight
}

// Streaming deltas mutate message parts in place, so the watch must be deep.
// `flush: 'post'` runs after Vue has rendered the new content.
watch(
  [chatMessages, () => result.value, chatError, busy],
  () => {
    if (followOutput.value) scrollToLatest()
  },
  { deep: true, flush: 'post' }
)

onMounted(() => {
  initFlowTheme()
  document.addEventListener('pointerdown', onDocumentPointerDown)
  window.addEventListener('keydown', onTabsMenuKeydown)
  void subscribeLlmConfig((config: AcApLlmConfig) => {
    const hadConfig = llmConfig.value !== null
    llmConfig.value = config
    // Settings changed: rebuild the agent so the new model takes effect.
    if (hadConfig) resetChat()
  })
})

watch(activeTask, task => {
  for (const key of Object.keys(paramValues)) delete paramValues[key]
  if (task) {
    for (const param of task.params) paramValues[param.key] = param.default
  }
})

function toggleTab(tab: TabId): void {
  activeTab.value = activeTab.value === tab ? null : tab
}

function pickTask(task: FlowTask): void {
  if (!llmOk.value) {
    void openLlmSettings(document.getElementById('app')!, 'llm')
    return
  }
  activeTask.value = activeTask.value?.id === task.id ? null : task
  // The task bar is a picker: collapse it once a task is chosen so the
  // composer (task chip + parameter fields) is unobstructed.
  activeTab.value = null
}

/** Adds files from the picker / drop; every supported file gets its own tab. */
async function attachFiles(pickedFiles: File[]): Promise<void> {
  const valid = pickedFiles.filter(item => isSupportedFile(item.name))
  if (!valid.length) return
  const added: FlowAttachment[] = []
  try {
    for (const picked of valid) {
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
  // preference; with it off the user opens the preview explicitly and lands on
  // that same newest tab.
  if (flowAutoOpenPanel.value) viewerOpen.value = true
  activeViewerTab.value = added[added.length - 1]!.id
  error.value = ''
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
 * The viewer host lives in the drawing tabs. When a CAD tab becomes visible its
 * document has to be opened (once) or activated in the doc manager's MDI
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

onBeforeUnmount(() => {
  tabsStripObserver?.disconnect()
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  window.removeEventListener('keydown', onTabsMenuKeydown)
  void clearAllAttachments()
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
  // Reveal the drawing tab first so the canvas has a real size when the viewer
  // is created and the blank document is opened.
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

function paramLabel(task: FlowTask, key: string): FlowMessageKey {
  return task.params.find(p => p.key === key)?.labelKey ?? 'activeTask'
}

/** Builds the first user turn describing the task the user picked. */
function buildTaskMessage(task: FlowTask, instruction: string): string {
  const kind = task.extraction
    ? 'Info Extraction'
    : task.kind === 'restore-image'
      ? 'Drawing Generation'
      : 'Drawing Conversion'
  // Export options are applied by the tool from the composer state, so the
  // message only informs the model. A password must never enter the transcript.
  const modelParams = Object.fromEntries(
    visibleParams.value
      .filter(param => param.key !== 'password')
      .map(param => [param.key, paramValues[param.key] ?? param.default])
  )
  // A task applies to every attachment of the relevant kind. List them all so
  // the model knows the batch scope even though one tool call handles them.
  const needsImage = task.kind === 'restore-image'
  const targetFiles = attachments.value.filter(item =>
    needsImage ? item.isImage : !item.isImage
  )
  const fileLines = targetFiles.map(
    item =>
      `  - ${item.file.name} (${item.isImage ? 'image' : 'DWG / DXF drawing'})`
  )
  return [
    `Task: ${flowT(task.titleKey)} (${task.id})`,
    `Task type: ${kind}`,
    `Parameters: ${JSON.stringify(modelParams)}`,
    `Attached files (${targetFiles.length}, all are task targets):`,
    ...(fileLines.length ? fileLines : ['  - (none)']),
    instruction.trim() ? `User instruction: ${instruction.trim()}` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

async function runTask(): Promise<void> {
  const task = activeTask.value
  if (!task || !llmOk.value || busy.value) return
  error.value = ''
  // A task targets every attachment of the relevant kind, not just the active
  // tab. Require at least one matching file; reveal a sensible tab for the
  // live preview (the task tool itself still processes all of them).
  const needsImage = task.kind === 'restore-image'
  const targets = attachments.value.filter(item =>
    needsImage ? item.isImage : !item.isImage
  )
  if (!targets.length) {
    error.value = flowT(needsImage ? 'imageRequired' : 'noAttachment')
    return
  }
  if (
    !activeViewerTab.value ||
    !targets.some(item => item.id === activeViewerTab.value)
  ) {
    openViewer(targets[0]!.id)
  }
  const text = buildTaskMessage(task, prompt.value)
  prompt.value = ''
  try {
    // Generation tasks open the panel up front so the user watches the drawing
    // appear instead of only seeing a download at the very end. A viewer that
    // cannot initialize must not abort the task: the restore tool re-creates a
    // writable document (or falls back to a headless one) when it runs.
    if (task.kind === 'restore-image') {
      try {
        await prepareGeneration()
      } catch (e) {
        generatedDrawing.value = false
        generation.value = {
          phase: 'error',
          entityCount: 0,
          detail: (e as Error).message
        }
      }
    }
    await startTask(text, expectedFlowTool(task))
    // Extraction / export tools activate every document in turn; restore the
    // tab the user actually selected so the canvas matches the highlighted tab.
    // Generation intentionally ends on the generated tab, so skip it there.
    if (task.kind !== 'restore-image') void activateActiveTab()
  } catch (e) {
    if (generation.value && generation.value.phase !== 'done') {
      generation.value = {
        phase: 'error',
        entityCount: generation.value.entityCount,
        detail: (e as Error).message
      }
    }
    error.value = flowT('errorPrefix') + (e as Error).message
  }
}

/** Send: run the selected task, or continue the conversation as a follow-up. */
async function sendOrFollowup(): Promise<void> {
  followOutput.value = true
  if (activeTask.value) {
    await runTask()
    return
  }
  const text = prompt.value.trim()
  if (!text || !llmOk.value || busy.value) return
  error.value = ''
  prompt.value = ''
  try {
    await askFollowup(text)
  } catch (e) {
    error.value = flowT('errorPrefix') + (e as Error).message
  }
}

/** Enter sends, Shift+Enter inserts a newline (IME-safe). */
function onComposerKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  void sendOrFollowup()
}

function stopAgent(): void {
  void chat.value.stop()
  // A user-initiated stop is not a generation failure. Drop the in-flight
  // progress strip so the panel stops claiming entities are still arriving;
  // entities already drawn stay on the canvas.
  const state = generation.value
  if (state && state.phase !== 'done' && state.phase !== 'error') {
    generation.value = null
  }
}

/** The composer button starts a turn, then becomes the stop control. */
function onSendClick(): void {
  if (busy.value) {
    stopAgent()
    return
  }
  void sendOrFollowup()
}

function clearConversation(): void {
  resetChat()
  result.value = null
  error.value = ''
  followOutput.value = true
}
</script>

<template>
  <div
    class="cad-flow"
    :class="{
      'is-chatting': chatStarted,
      'is-viewer-fullscreen': viewerFullscreen
    }"
  >
    <div
      ref="flowBody"
      class="flow-body"
      :class="{ 'is-resizing': draggingDivider }"
    >
      <div class="flow-content">
        <header class="flow-header">
          <div v-if="!chatStarted" class="flow-heading">
            <h1 :title="flowT('title')">{{ flowT('title') }}</h1>
            <p>{{ flowT('subtitle') }}</p>
          </div>
          <FlowHeaderActions
            :chat-started="chatStarted"
            :busy="busy"
            :can-open-viewer="canOpenViewer"
            :viewer-open="viewerOpen"
            :viewer-fullscreen="viewerFullscreen"
            :has-hidden-drawing="hasHiddenDrawing"
            @toggle-viewer="toggleViewer"
            @clear-conversation="clearConversation"
          />
        </header>

        <nav v-if="!chatStarted" class="flow-tabs">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            :class="['flow-tab', { 'is-active': activeTab === tab.id }]"
            @click="toggleTab(tab.id)"
          >
            {{ flowT(tab.labelKey) }}
          </button>
        </nav>

        <main class="flow-main">
          <section class="flow-center" :class="{ 'is-welcome': !chatStarted }">
            <div
              ref="outputHost"
              class="flow-output"
              @scroll.passive="onOutputScroll"
            >
              <div v-if="error" class="flow-error">{{ error }}</div>

              <FlowAgentTrace
                v-if="chatStarted"
                :messages="chatMessages"
                :error="chatError"
                :busy="busy"
              />

              <section v-if="chatStarted && result" class="flow-results">
                <div class="flow-results-head">
                  <h2>{{ flowT('results') }}</h2>
                </div>
                <div v-if="result.narrative" class="flow-narrative">
                  <h3>{{ flowT('aiSummary') }}</h3>
                  <p>{{ result.narrative }}</p>
                </div>
                <div v-if="result.checks.length" class="flow-check-lines">
                  <p v-for="(check, index) in result.checks" :key="index">
                    {{ check.message }}
                  </p>
                </div>
                <p class="flow-excel-hint">{{ flowT('excelHint') }}</p>
              </section>
            </div>

            <footer v-if="activeTab" class="flow-taskbar">
              <button class="flow-taskbar-close" @click="activeTab = null">
                ×
              </button>
              <button
                v-for="task in visibleTasks"
                :key="task.id"
                :class="[
                  'flow-task-card',
                  { 'is-active': activeTask?.id === task.id }
                ]"
                @click="pickTask(task)"
              >
                <strong>{{ flowT(task.titleKey) }}</strong>
                <span>{{ flowT(task.hintKey) }}</span>
              </button>
            </footer>

            <div
              class="flow-composer"
              :class="{ 'is-dropping': droppingFiles }"
              @dragover="onComposerDragOver"
              @dragleave="onComposerDragLeave"
              @drop.prevent="onComposerDrop"
            >
              <div v-if="!llmOk" class="flow-warning">
                {{ flowT('llmMissing') }}
                <button
                  @click="
                    openLlmSettings($el.closest('#app') as HTMLElement, 'llm')
                  "
                >
                  {{ flowT('goSettings') }}
                </button>
              </div>
              <div v-if="activeTask" class="flow-active-task">
                {{ flowT('activeTask') }}: {{ flowT(activeTask.titleKey) }}
                <button @click="activeTask = null">
                  {{ flowT('clearTask') }}
                </button>
              </div>
              <div v-if="attachments.length" class="flow-attachment-list">
                <div
                  v-for="item in attachments"
                  :key="item.id"
                  :class="[
                    'flow-attachment',
                    { 'is-active': activeViewerTab === item.id }
                  ]"
                  role="button"
                  tabindex="0"
                  :title="flowT('openDrawingPanel')"
                  :aria-label="item.file.name"
                  @click="openViewer(item.id)"
                  @keydown.enter.prevent="openViewer(item.id)"
                  @keydown.space.prevent="openViewer(item.id)"
                >
                  <span class="flow-chip-icon">
                    {{ item.isImage ? '▧' : '▤' }}
                  </span>
                  <span class="flow-chip-name">{{ item.file.name }}</span>
                  <button
                    :title="flowT('closeTab')"
                    :aria-label="flowT('closeTab')"
                    @click.stop="removeAttachment(item.id)"
                  >
                    ×
                  </button>
                </div>
              </div>
              <div v-if="activeTask" class="flow-params">
                <label v-for="param in visibleParams" :key="param.key">
                  <span>{{ flowT(paramLabel(activeTask, param.key)) }}</span>
                  <select
                    v-if="param.type === 'select'"
                    v-model="paramValues[param.key]"
                  >
                    <option
                      v-for="option in param.options"
                      :key="option.value"
                      :value="option.value"
                    >
                      {{ flowT(option.labelKey) }}
                    </option>
                  </select>
                  <input
                    v-else
                    v-model="paramValues[param.key]"
                    :type="param.type === 'password' ? 'password' : 'text'"
                  />
                </label>
              </div>
              <textarea
                v-model="prompt"
                :placeholder="flowT('promptPlaceholder')"
                rows="3"
                :disabled="!llmOk"
                @keydown="onComposerKeydown"
              />
              <div class="flow-composer-footer">
                <input
                  ref="fileInput"
                  type="file"
                  accept=".dwg,.dxf,.png,.jpg,.jpeg,.webp,.bmp,.gif"
                  multiple
                  hidden
                  @change="onFileInputChange"
                />
                <button class="flow-add" @click="fileInput?.click()">＋</button>
                <span class="flow-attach-hint">{{ flowT('attachHint') }}</span>
                <button
                  class="flow-send"
                  :class="{ 'is-busy': busy }"
                  :disabled="!llmOk || (!busy && !activeTask && !prompt.trim())"
                  :title="busy ? flowT('agentStop') : flowT('send')"
                  :aria-label="busy ? flowT('agentStop') : flowT('send')"
                  @click="onSendClick"
                >
                  <svg v-if="busy" viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="6" y="6" width="12" height="12" rx="2" />
                  </svg>
                  <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 19V5M5 12l7-7 7 7" />
                  </svg>
                </button>
              </div>
            </div>
          </section>
        </main>
      </div>

      <div
        v-if="viewerOpen && !viewerFullscreen"
        class="flow-divider"
        role="separator"
        tabindex="0"
        aria-orientation="vertical"
        :aria-label="flowT('resizePanel')"
        :aria-valuenow="Math.round(viewerWidth)"
        @pointerdown="onDividerPointerDown"
        @pointermove="onDividerPointerMove"
        @pointerup="onDividerPointerUp"
        @pointercancel="onDividerPointerUp"
        @lostpointercapture="onDividerPointerUp"
        @keydown="onDividerKeydown"
      />
      <aside v-if="viewerOpen" class="flow-viewer" :style="viewerStyle">
        <div class="flow-viewer-head">
          <!-- Tabs share the header row with the action buttons; with a single
               tab the file name takes their place. One tab per attached file. -->
          <div
            v-if="viewerTabs.length > 1"
            ref="viewerTabsStrip"
            class="flow-viewer-tabs"
            role="tablist"
            :aria-label="flowT('viewerTabList')"
            @scroll.passive="measureTabsOverflow"
          >
            <div
              v-for="tab in viewerTabs"
              :key="tab.id"
              :data-tab-id="tab.id"
              :class="[
                'flow-viewer-tab',
                { 'is-active': activeViewerTab === tab.id }
              ]"
              role="tab"
              tabindex="0"
              :aria-selected="activeViewerTab === tab.id"
              :title="tab.label"
              @click="selectViewerTab(tab.id)"
              @keydown.enter.prevent="selectViewerTab(tab.id)"
              @keydown.space.prevent="selectViewerTab(tab.id)"
            >
              <span class="flow-viewer-tab-label">{{ tab.label }}</span>
              <button
                v-if="tab.id !== GENERATED_DRAWING_KEY"
                class="flow-viewer-tab-close"
                :title="flowT('closeTab')"
                :aria-label="flowT('closeTab')"
                @click.stop="closeViewerTab(tab.id)"
              >
                ×
              </button>
            </div>
          </div>
          <span v-else class="flow-viewer-name">{{ viewerName }}</span>
          <div class="flow-viewer-actions">
            <div
              v-if="viewerTabs.length > 1 && tabsOverflow"
              ref="tabsMenuWrap"
              class="flow-tabs-menu-wrap"
            >
              <button
                class="flow-icon-button flow-tabs-menu-toggle"
                :title="flowT('moreTabs')"
                :aria-label="flowT('moreTabs')"
                :aria-expanded="tabsMenuOpen"
                aria-haspopup="menu"
                @click="tabsMenuOpen = !tabsMenuOpen"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="5" cy="12" r="1.4" />
                  <circle cx="12" cy="12" r="1.4" />
                  <circle cx="19" cy="12" r="1.4" />
                </svg>
              </button>
              <div
                v-if="tabsMenuOpen"
                class="flow-tabs-menu"
                role="menu"
                :aria-label="flowT('viewerTabList')"
              >
                <button
                  v-for="tab in viewerTabs"
                  :key="tab.id"
                  role="menuitem"
                  :class="[
                    'flow-tabs-menu-item',
                    { 'is-active': activeViewerTab === tab.id }
                  ]"
                  @click="selectTabFromMenu(tab.id)"
                >
                  <span class="flow-tabs-menu-icon">
                    {{ tab.kind === 'image' ? '▧' : '▤' }}
                  </span>
                  <span class="flow-tabs-menu-label">{{ tab.label }}</span>
                </button>
              </div>
            </div>
            <button
              class="flow-icon-button flow-viewer-fullscreen"
              :title="
                flowT(viewerFullscreen ? 'exitFullscreen' : 'enterFullscreen')
              "
              :aria-label="
                flowT(viewerFullscreen ? 'exitFullscreen' : 'enterFullscreen')
              "
              :aria-pressed="viewerFullscreen"
              @click="toggleViewerFullscreen"
            >
              <svg
                v-if="viewerFullscreen"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
              </svg>
              <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
              </svg>
            </button>
            <button
              class="flow-icon-button flow-viewer-close"
              :title="flowT('close')"
              :aria-label="flowT('close')"
              @click="closeViewer"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
        <div class="flow-viewer-body">
          <div v-show="activeTabInfo?.kind === 'image'" class="flow-image-host">
            <img
              :src="activeImageUrl"
              :alt="activeAttachment?.file.name ?? ''"
            />
          </div>
          <div
            v-show="activeTabInfo?.kind === 'drawing'"
            ref="viewerHost"
            class="flow-viewer-host"
          />
          <p
            v-if="
              activeViewerTab === GENERATED_DRAWING_KEY &&
              generation?.phase === 'preparing'
            "
            class="flow-viewer-placeholder"
          >
            {{ flowT('generationWaiting') }}
          </p>
        </div>
        <div
          v-if="generation"
          class="flow-generation"
          :class="{
            'is-done': generation.phase === 'done',
            'is-error': generation.phase === 'error'
          }"
          :title="generation.detail ?? ''"
          aria-live="polite"
        >
          <span class="flow-generation-dot" />
          <span>{{ flowT(generationPhaseKey) }}</span>
          <span v-if="generation.fileName" class="flow-generation-file">
            {{ generation.fileName }}
          </span>
          <span v-if="generation.entityCount" class="flow-generation-count">
            {{ flowT('generationEntities') }}: {{ generation.entityCount
            }}<template v-if="generation.total"
              >/{{ generation.total }}</template
            >
          </span>
          <span v-if="generation.detail" class="flow-generation-detail">
            {{ generation.detail }}
          </span>
          <span
            v-if="generation.total && generation.phase === 'drawing'"
            class="flow-generation-track"
          >
            <span
              class="flow-generation-fill"
              :style="{
                width: `${Math.min(100, (generation.entityCount / generation.total) * 100)}%`
              }"
            />
          </span>
        </div>
      </aside>
    </div>
  </div>
</template>
