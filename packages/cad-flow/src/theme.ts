import { type Ref,ref } from 'vue'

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
 * `data-ml-ui-theme` is what `resolveUiTheme()` reads in cad-simple-viewer, so
 * setting it here keeps the shared LLM settings dialog and viewer chrome on
 * the same theme as the cad-flow page instead of their dark fallback.
 */
export function applyFlowTheme(theme: FlowTheme): void {
  flowTheme.value = theme
  const root = document.documentElement
  root.setAttribute('data-flow-theme', theme)
  root.setAttribute('data-ml-ui-theme', theme)
  root.style.colorScheme = theme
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
  applyFlowTheme(markup === 'light' || markup === 'dark' ? markup : flowTheme.value)
}

/** Switches between light and dark. */
export function toggleFlowTheme(): void {
  applyFlowTheme(flowTheme.value === 'dark' ? 'light' : 'dark')
}
