<script setup lang="ts">
import { flowLocale, flowT, setFlowLocale } from './i18n/index.js'
import { openLlmSettings } from './llm.js'
import { flowTheme, toggleFlowTheme } from './theme.js'

defineProps<{
  chatStarted: boolean
  busy: boolean
  canOpenViewer: boolean
  viewerOpen: boolean
  viewerFullscreen: boolean
  hasHiddenDrawing: boolean
}>()

const emit = defineEmits<{
  toggleViewer: []
  clearConversation: []
}>()
</script>

<template>
  <div class="flow-header-actions">
    <button
      v-if="canOpenViewer && !viewerFullscreen"
      class="flow-icon-button flow-panel-toggle"
      :class="{ 'is-active': viewerOpen }"
      :title="flowT(viewerOpen ? 'closeDrawingPanel' : 'openDrawingPanel')"
      :aria-label="flowT(viewerOpen ? 'closeDrawingPanel' : 'openDrawingPanel')"
      :aria-pressed="viewerOpen"
      @click="emit('toggleViewer')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M14 4v16" />
      </svg>
      <span v-if="hasHiddenDrawing" class="flow-panel-badge" />
    </button>
    <button
      v-if="chatStarted && !busy"
      class="flow-icon-button flow-new-chat"
      :title="flowT('agentClear')"
      :aria-label="flowT('agentClear')"
      @click="emit('clearConversation')"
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
        setFlowLocale(($event.target as HTMLSelectElement).value as never)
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
</template>
