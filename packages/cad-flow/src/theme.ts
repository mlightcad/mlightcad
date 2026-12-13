import { acedApplyUiTheme } from '@mlightcad/cad-simple-viewer'
import { type Ref, ref } from 'vue'

/** UI theme shared by cad-flow and the embedded simple-viewer chrome. */
export type FlowTheme = 'light' | 'dark'

const STORAGE_KEY = 'mlightcad.flow.theme'

function detect(): FlowTheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // Storage can be unavailable in private browsing mode.
  }
  return typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

/** Reactive theme used by the Vue UI. */
export const flowTheme: Ref<FlowTheme> = ref(detect())

/**
 * Applies a theme to the document root.
 *
 * `--flow-*` tokens follow `data-flow-theme` in CSS. `acedApplyUiTheme`
 * additionally sets `data-ml-ui-theme` (what `resolveUiTheme()` reads) and
 * broadcasts the change so framework-free chrome such as the shared LLM
 * settings dialog refreshes its inline `--ml-ui-*` tokens while open.
 */
export function applyFlowTheme(theme: FlowTheme): void {
  flowTheme.value = theme
  document.documentElement.setAttribute('data-flow-theme', theme)
  acedApplyUiTheme(theme)
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // The theme still applies for this session without persistence.
  }
}

/**
 * Synchronizes reactive state with the attribute set by `index.html` before
 * Vue mounts, so the first paint cannot flash the wrong theme.
 */
export function initFlowTheme(): void {
  const markup = document.documentElement.getAttribute('data-flow-theme')
  applyFlowTheme(
    markup === 'light' || markup === 'dark' ? markup : flowTheme.value
  )
}
