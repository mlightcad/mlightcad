import { type Ref, ref } from 'vue'

/**
 * User preferences of the flow UI that are not owned by a plugin.
 *
 * They live in `localStorage` like the theme, so the General tab of the settings
 * page is a plain DOM control while the composer reads the same reactive value.
 */
const AUTO_OPEN_PANEL_KEY = 'mlightcad.flow.autoOpenPanel'

function detectAutoOpenPanel(): boolean {
  try {
    const stored = localStorage.getItem(AUTO_OPEN_PANEL_KEY)
    // Opt-out: an unset key (or a corrupt value) keeps the default of true.
    if (stored !== null) return stored !== 'false'
  } catch {
    // Storage can be unavailable in private browsing mode.
  }
  return true
}

/**
 * Whether attaching a DWG / DXF / image automatically reveals the right-hand
 * preview panel. Defaults to true.
 */
export const flowAutoOpenPanel: Ref<boolean> = ref(detectAutoOpenPanel())

/** Updates and persists the auto-open preference. */
export function setFlowAutoOpenPanel(value: boolean): void {
  flowAutoOpenPanel.value = value
  try {
    localStorage.setItem(AUTO_OPEN_PANEL_KEY, String(value))
  } catch {
    // The preference still applies for this session without persistence.
  }
}
