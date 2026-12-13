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
import { initFlowTheme } from './theme.js'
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
const canOpenViewer = computed(
  () => Boolean(file.value) || generatedDrawing.value
)
/** A finished / in-progress generated drawing is hidden behind the toggle. */
const hasHiddenDrawing = computed(
  () => !viewerOpen.value && generatedDrawing.value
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
    void openLlmSettings(document.getElementById('app')!, 'llm')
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
    // A drawing finished while the panel was closed was framed against the
    // parked off-screen host; frame it again against the real panel size.
    if (generation.value?.phase === 'done') zoomGeneratedDrawing()
    scheduleViewResize()
  } catch (e) {
    error.value = flowT('errorPrefix') + (e as Error).message
  }
})

onBeforeUnmount(() => setImagePreview(null))

/** Waits until the panel (mounted with v-if) has laid out its host element. */
async function waitForViewerHost(): Promise<HTMLElement | null> {
  await nextTick()
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  return viewerHost.value
}

/**
 * Opens the right-hand panel and selects the tab matching the attachment.
 * With no explicit tab the generated drawing wins over the source image: after
 * the panel was closed during `restore-image`, this is what the user wants to
 * get back to.
 */
function openViewer(tab?: ViewerTabId): void {
  if (!canOpenViewer.value) return
  viewerOpen.value = true
  const requested =
    tab ?? (generatedDrawing.value || !isImage.value ? 'drawing' : 'image')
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
  return [
    `Task: ${flowT(task.titleKey)} (${task.id})`,
    `Task type: ${kind}`,
    `Parameters: ${JSON.stringify(modelParams)}`,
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

            <div class="flow-composer">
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
              <div
                v-if="file"
                class="flow-attachment"
                role="button"
                tabindex="0"
                :title="flowT('openDrawingPanel')"
                :aria-label="flowT('openDrawingPanel')"
                @click="openViewer(isImage ? 'image' : 'drawing')"
                @keydown.enter.prevent="
                  openViewer(isImage ? 'image' : 'drawing')
                "
                @keydown.space.prevent="
                  openViewer(isImage ? 'image' : 'drawing')
                "
              >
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
