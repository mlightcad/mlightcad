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
import type { FlowGenerationState } from './core/generation.js'
import type { FlowResult } from './core/runner.js'
import { type FlowTask, type TabId, tasksForTab } from './core/tasks.js'
import FlowAgentTrace from './FlowAgentTrace.vue'
import {
  flowLocale,
  flowT,
  registerFlowI18n,
  setFlowLocale
} from './i18n/index.js'
import type { FlowMessageKey } from './i18n/messages.js'
import { llmConfigured, openLlmSettings, subscribeLlmConfig } from './llm.js'
import { flowTheme, initFlowTheme, toggleFlowTheme } from './theme.js'
import {
  dockViewer,
  ensureDatabase,
  forgetDrawing,
  openGeneratedDrawing,
  releaseContainer,
  resizeDrawingView,
  showDrawing,
  zoomGeneratedDrawing
} from './viewer.js'

registerFlowI18n()

/** Default share of the body taken by the drawing panel, in percent. */
const DEFAULT_VIEWER_WIDTH = 46
/** Smallest usable widths, in px, of the two sides of the splitter. */
const MIN_CONTENT_WIDTH = 320
const MIN_VIEWER_WIDTH = 240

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
const prompt = ref('')
const file = shallowRef<File | null>(null)
const fileBytes = shallowRef<ArrayBuffer | null>(null)
const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|bmp|gif)$/i

function isImageFile(fileName: string): boolean {
  return IMAGE_EXTENSIONS.test(fileName)
}

const isImage = computed(() =>
  Boolean(file.value && isImageFile(file.value.name))
)
/** Object URL for the attached image shown in the right-hand panel. */
const imagePreviewUrl = shallowRef('')
let imageObjectUrl: string | null = null

/** Releases the old preview URL before another attachment replaces it. */
function setImagePreview(next: File | null): void {
  if (imageObjectUrl) {
    URL.revokeObjectURL(imageObjectUrl)
    imageObjectUrl = null
  }
  imagePreviewUrl.value = ''
  if (next && isImageFile(next.name)) {
    imageObjectUrl = URL.createObjectURL(next)
    imagePreviewUrl.value = imageObjectUrl
  }
}
/** Tabs of the right-hand panel: the attached image and the CAD canvas. */
type ViewerTabId = 'image' | 'drawing'

const viewerOpen = ref(false)
const viewerHost = ref<HTMLElement | null>(null)
const activeViewerTab = ref<ViewerTabId | null>(null)
/** True once a blank / generated document exists in the live viewer. */
const generatedDrawing = ref(false)
/** Live image-to-drawing generation progress, null outside that task. */
const generation = shallowRef<FlowGenerationState | null>(null)
const flowBody = ref<HTMLElement | null>(null)
/** Percent of the body width occupied by the right-hand drawing panel. */
const viewerWidth = ref(DEFAULT_VIEWER_WIDTH)
/** Fullscreen here means the panel covers the whole browser content area. */
const viewerFullscreen = ref(false)
const draggingDivider = ref(false)
let dividerPointerId: number | null = null
let resizeFrame = 0

const viewerStyle = computed(() =>
  viewerFullscreen.value ? undefined : { flexBasis: `${viewerWidth.value}%` }
)

/** Tabs the panel offers: only what actually has content behind it. */
const viewerTabs = computed<
  Array<{ id: ViewerTabId; labelKey: FlowMessageKey }>
>(() => {
  const available: Array<{ id: ViewerTabId; labelKey: FlowMessageKey }> = []
  if (isImage.value && imagePreviewUrl.value) {
    available.push({ id: 'image', labelKey: 'viewerTabImage' })
  }
  if (generatedDrawing.value || (file.value && !isImage.value)) {
    available.push({
      id: 'drawing',
      labelKey: generatedDrawing.value
        ? 'viewerTabGenerated'
        : 'viewerTabDrawing'
    })
  }
  return available
})

const viewerName = computed(() =>
  activeViewerTab.value === 'drawing' && generatedDrawing.value
    ? flowT('viewerTabGenerated')
    : (file.value?.name ?? '')
)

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
const runtime: FlowAgentRuntime = {
  getAttached: () =>
    file.value && fileBytes.value
      ? { file: file.value, bytes: fileBytes.value, isImage: isImage.value }
      : null,
  getParams: () => ({ ...paramValues }),
  getPrompt: () => prompt.value,
  getLocale: () => flowLocale.value,
  getDatabase: async () => {
    if (!file.value || !fileBytes.value || isImage.value) return null
    return ensureDatabase(file.value.name, fileBytes.value)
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
      activeViewerTab.value = 'drawing'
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
    void openLlmSettings(document.getElementById('app')!)
    return
  }
  activeTask.value = activeTask.value?.id === task.id ? null : task
  // The task bar is a picker: collapse it once a task is chosen so the
  // composer (task chip + parameter fields) is unobstructed.
  activeTab.value = null
}

async function attachFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0]
  if (!picked) return
  if (viewerHost.value) releaseContainer(viewerHost.value)
  viewerOpen.value = false
  activeViewerTab.value = null
  generatedDrawing.value = false
  generation.value = null
  await forgetDrawing()
  resetChat()
  file.value = picked
  fileBytes.value = await picked.arrayBuffer()
  setImagePreview(picked)
  result.value = null
  error.value = ''
  input.value = ''
}

async function clearAttachment(): Promise<void> {
  if (viewerHost.value) releaseContainer(viewerHost.value)
  file.value = null
  fileBytes.value = null
  setImagePreview(null)
  viewerOpen.value = false
  activeViewerTab.value = null
  generatedDrawing.value = false
  generation.value = null
  result.value = null
  error.value = ''
  resetChat()
  await forgetDrawing()
}

/** Keeps both sides wide enough to stay usable at any window size. */
function clampViewerWidth(percent: number): number {
  const bodyWidth = flowBody.value?.getBoundingClientRect().width ?? 0
  if (!bodyWidth) return percent
  const min = (MIN_VIEWER_WIDTH / bodyWidth) * 100
  const max = Math.max(min, 100 - (MIN_CONTENT_WIDTH / bodyWidth) * 100)
  return Math.min(Math.max(percent, min), max)
}

/** Coalesces the viewer re-sync into one animation frame while dragging. */
function scheduleViewResize(): void {
  if (resizeFrame) return
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0
    resizeDrawingView()
  })
}

function onDividerPointerDown(event: PointerEvent): void {
  const divider = event.currentTarget as HTMLElement
  dividerPointerId = event.pointerId
  divider.setPointerCapture(event.pointerId)
  draggingDivider.value = true
  event.preventDefault()
}

function onDividerPointerMove(event: PointerEvent): void {
  if (!draggingDivider.value || event.pointerId !== dividerPointerId) return
  const rect = flowBody.value?.getBoundingClientRect()
  if (!rect?.width) return
  viewerWidth.value = clampViewerWidth(
    ((rect.right - event.clientX) / rect.width) * 100
  )
  scheduleViewResize()
}

function onDividerPointerUp(event: PointerEvent): void {
  if (event.pointerId !== dividerPointerId) return
  const divider = event.currentTarget as HTMLElement
  if (divider.hasPointerCapture(event.pointerId)) {
    divider.releasePointerCapture(event.pointerId)
  }
  dividerPointerId = null
  draggingDivider.value = false
  scheduleViewResize()
}

/** Arrow keys move the splitter for keyboard users. */
function onDividerKeydown(event: KeyboardEvent): void {
  const step = event.shiftKey ? 10 : 2
  if (event.key === 'ArrowLeft') {
    viewerWidth.value = clampViewerWidth(viewerWidth.value + step)
  } else if (event.key === 'ArrowRight') {
    viewerWidth.value = clampViewerWidth(viewerWidth.value - step)
  } else if (event.key === 'Home') {
    viewerWidth.value = clampViewerWidth(DEFAULT_VIEWER_WIDTH)
  } else {
    return
  }
  event.preventDefault()
  scheduleViewResize()
}

function toggleViewerFullscreen(): void {
  viewerFullscreen.value = !viewerFullscreen.value
  void nextTick(scheduleViewResize)
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && viewerFullscreen.value) {
    viewerFullscreen.value = false
  }
}

// The panel can also be closed by replacing / clearing the attachment.
watch(viewerOpen, open => {
  if (!open) viewerFullscreen.value = false
})

// A tab can disappear when the attachment is replaced; keep the selection valid.
watch(viewerTabs, tabs => {
  if (
    activeViewerTab.value &&
    !tabs.some(tab => tab.id === activeViewerTab.value)
  ) {
    activeViewerTab.value = tabs[0]?.id ?? null
  }
})

/**
 * The viewer host lives in the drawing tab. When that tab becomes visible the
 * host has to be docked again (it may have been parked off-screen) and the
 * canvas re-synced for the newly visible container.
 */
watch([activeViewerTab, viewerOpen], async ([tab, open]) => {
  if (!open || tab !== 'drawing') return
  await nextTick()
  const container = viewerHost.value
  if (!container) return
  try {
    await dockViewer(container)
    scheduleViewResize()
  } catch (e) {
    error.value = flowT('errorPrefix') + (e as Error).message
  }
})

onMounted(() => window.addEventListener('keydown', onWindowKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown)
  if (resizeFrame) cancelAnimationFrame(resizeFrame)
  setImagePreview(null)
})

/** Waits until the panel (mounted with v-if) has laid out its host element. */
async function waitForViewerHost(): Promise<HTMLElement | null> {
  await nextTick()
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  return viewerHost.value
}

/** Opens the right-hand panel and selects the tab matching the attachment. */
function openViewer(tab?: ViewerTabId): void {
  if (!file.value && !generatedDrawing.value) return
  viewerOpen.value = true
  const requested = tab ?? (isImage.value ? 'image' : 'drawing')
  activeViewerTab.value = viewerTabs.value.some(item => item.id === requested)
    ? requested
    : (viewerTabs.value[0]?.id ?? null)
  error.value = ''
  // A CAD attachment needs its bytes parsed into the live viewer document;
  // generated drawings are already open, and images are plain DOM previews.
  void showAttachedDrawing()
}

function selectViewerTab(tab: ViewerTabId): void {
  activeViewerTab.value = tab
}

async function showAttachedDrawing(): Promise<void> {
  if (
    generatedDrawing.value ||
    !file.value ||
    !fileBytes.value ||
    isImage.value
  ) {
    return
  }
  const container = await waitForViewerHost()
  if (!container || activeViewerTab.value !== 'drawing') return
  try {
    await showDrawing(container, file.value.name, fileBytes.value)
  } catch (e) {
    error.value = flowT('errorPrefix') + (e as Error).message
  }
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
  activeViewerTab.value = 'drawing'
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
  activeViewerTab.value = null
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
  return [
    `Task: ${flowT(task.titleKey)} (${task.id})`,
    `Task type: ${kind}`,
    `Parameters: ${JSON.stringify({ ...paramValues })}`,
    `Attached file: ${file.value?.name ?? ''} (${
      isImage.value ? 'image' : 'DWG / DXF drawing'
    })`,
    instruction.trim() ? `User instruction: ${instruction.trim()}` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

async function runTask(): Promise<void> {
  const task = activeTask.value
  if (!task || !llmOk.value || busy.value) return
  error.value = ''
  if (!file.value || !fileBytes.value) {
    error.value = flowT(
      task.kind === 'restore-image' ? 'imageRequired' : 'noAttachment'
    )
    return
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
            <h1>{{ flowT('title') }}</h1>
            <p>{{ flowT('subtitle') }}</p>
          </div>
          <div class="flow-header-actions">
            <button
              v-if="chatStarted && !busy"
              class="flow-icon-button flow-new-chat"
              :title="flowT('agentClear')"
              :aria-label="flowT('agentClear')"
              @click="clearConversation"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <path d="M12 8v8M8 12h8" />
              </svg>
            </button>
            <button
              class="flow-theme-toggle"
              :title="flowT('themeToggle')"
              :aria-label="flowT('themeToggle')"
              @click="toggleFlowTheme"
            >
              {{ flowTheme === 'dark' ? '☀' : '☾' }}
            </button>
            <select
              class="flow-locale"
              :value="flowLocale"
              :aria-label="flowT('locale')"
              @change="
                setFlowLocale(
                  ($event.target as HTMLSelectElement).value as never
                )
              "
            >
              <option value="en">English</option>
              <option value="zh">中文</option>
              <option value="ja">日本語</option>
              <option value="ko">한국어</option>
              <option value="tr">Türkçe</option>
              <option value="cs">Čeština</option>
              <option value="ar">العربية</option>
            </select>
            <button
              class="flow-settings flow-icon-button"
              :title="flowT('settings')"
              :aria-label="flowT('settings')"
              @click="openLlmSettings($el.closest('#app') as HTMLElement)"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path
                  d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
                />
              </svg>
            </button>
          </div>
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

            <div class="flow-composer">
              <div v-if="!llmOk" class="flow-warning">
                {{ flowT('llmMissing') }}
                <button
                  @click="openLlmSettings($el.closest('#app') as HTMLElement)"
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
              <div v-if="file" class="flow-attachment" @click="openViewer()">
                <span class="flow-chip-icon">{{ isImage ? '▧' : '▤' }}</span>
                <span>{{ file.name }}</span>
                <button
                  :title="flowT('close')"
                  :aria-label="flowT('close')"
                  @click.stop="clearAttachment"
                >
                  ×
                </button>
              </div>
              <div v-if="activeTask" class="flow-params">
                <label v-for="param in activeTask.params" :key="param.key">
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
                  <input v-else v-model="paramValues[param.key]" type="text" />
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
                  hidden
                  @change="attachFile"
                />
                <button
                  class="flow-add"
                  :disabled="!llmOk"
                  @click="fileInput?.click()"
                >
                  ＋
                </button>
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
               tab the file name takes their place. -->
          <div
            v-if="viewerTabs.length > 1"
            class="flow-viewer-tabs"
            role="tablist"
            :aria-label="flowT('viewerTabDrawing')"
          >
            <button
              v-for="tab in viewerTabs"
              :key="tab.id"
              :class="[
                'flow-viewer-tab',
                { 'is-active': activeViewerTab === tab.id }
              ]"
              role="tab"
              :aria-selected="activeViewerTab === tab.id"
              @click="selectViewerTab(tab.id)"
            >
              {{ flowT(tab.labelKey) }}
            </button>
          </div>
          <span v-else class="flow-viewer-name">{{ viewerName }}</span>
          <div class="flow-viewer-actions">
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
          <div v-show="activeViewerTab === 'image'" class="flow-image-host">
            <img :src="imagePreviewUrl" :alt="file?.name ?? ''" />
          </div>
          <div
            v-show="activeViewerTab === 'drawing'"
            ref="viewerHost"
            class="flow-viewer-host"
          />
          <p
            v-if="
              activeViewerTab === 'drawing' && generation?.phase === 'preparing'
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
