import type {
  AcApLlmConfig,
  AcUiLlmSettingsTab
} from '@mlightcad/cad-llm-plugin'

import {
  flowLocale,
  flowLocaleOptions,
  flowT,
  setFlowLocale
} from './i18n/index.js'
import { flowAutoOpenPanel, setFlowAutoOpenPanel } from './preferences.js'
import { applyFlowTheme, type FlowTheme, flowTheme } from './theme.js'

/** Whether an LLM is usable: active model set, key present and base URL valid. */
export function llmConfigured(config: AcApLlmConfig): boolean {
  if (!config.activeProviderId || !config.activeModel) return false
  const provider = config.providers.find(
    item => item.id === config.activeProviderId
  )
  if (!provider || !provider.apiKey.trim()) return false
  if (provider.kind === 'custom' && !provider.baseUrl.trim()) return false
  return true
}

/** Loads the LLM plugin lazily so the AI SDK stays out of the main chunk. */
async function llmPlugin() {
  return import('@mlightcad/cad-llm-plugin')
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** Locale, theme and preview preferences on the General settings tab. */
function createGeneralTab(): HTMLElement {
  const content = element('div', 'flow-settings-general')

  const localeField = element('label', 'flow-settings-field')
  const localeSelect = element('select', 'flow-settings-select')
  for (const option of flowLocaleOptions) {
    const item = document.createElement('option')
    item.value = option.value
    item.textContent = option.label
    localeSelect.appendChild(item)
  }
  localeSelect.value = flowLocale.value
  localeSelect.addEventListener('change', () => {
    const picked = flowLocaleOptions.find(
      option => option.value === localeSelect.value
    )
    if (picked) setFlowLocale(picked.value)
  })
  localeField.append(
    element('span', 'flow-settings-field-label', flowT('locale')),
    localeSelect
  )

  const themeField = element('div', 'flow-settings-field')
  const themeGroup = element('div', 'flow-settings-theme')
  themeGroup.setAttribute('role', 'group')
  themeGroup.setAttribute('aria-label', flowT('themeToggle'))
  const themes: Array<{ value: FlowTheme; label: string; icon: string }> = [
    { value: 'light', label: flowT('themeLight'), icon: '☀' },
    { value: 'dark', label: flowT('themeDark'), icon: '☾' }
  ]
  const buttons: HTMLButtonElement[] = []
  const syncTheme = () => {
    buttons.forEach((button, index) => {
      const active = themes[index].value === flowTheme.value
      button.classList.toggle('is-active', active)
      button.setAttribute('aria-pressed', String(active))
    })
  }
  for (const theme of themes) {
    const button = element(
      'button',
      'flow-settings-theme-button',
      `${theme.icon} ${theme.label}`
    )
    button.type = 'button'
    button.addEventListener('click', () => {
      applyFlowTheme(theme.value)
      syncTheme()
    })
    buttons.push(button)
  }
  syncTheme()
  themeGroup.append(...buttons)
  themeField.append(
    element('span', 'flow-settings-field-label', flowT('theme')),
    themeGroup
  )

  const autoOpenField = element('div', 'flow-settings-field')
  const autoOpenLabel = element('label', 'flow-settings-toggle')
  const autoOpenInput = element('input', 'flow-settings-checkbox')
  autoOpenInput.type = 'checkbox'
  autoOpenInput.checked = flowAutoOpenPanel.value
  autoOpenInput.addEventListener('change', () =>
    setFlowAutoOpenPanel(autoOpenInput.checked)
  )
  autoOpenLabel.append(
    autoOpenInput,
    element('span', '', flowT('autoOpenPanel'))
  )
  autoOpenField.append(
    autoOpenLabel,
    element('span', 'flow-settings-field-hint', flowT('autoOpenPanelHint'))
  )

  content.append(localeField, themeField, autoOpenField)
  return content
}

/**
 * Opens the shared settings dialog as a full page with a General tab (locale,
 * theme and preview preferences) plus the built-in LLM tab. `initialTabId` lets
 * the "LLM not configured" warnings land directly on the model settings.
 *
 * Labels and the General tab content are supplied as getters / a factory so
 * the dialog can rebuild them in the new language when the locale changes
 * while the page is open, instead of waiting for a close and reopen.
 */
export async function openLlmSettings(
  host: HTMLElement,
  initialTabId?: 'general' | 'llm'
): Promise<void> {
  const mod = await llmPlugin()
  const general: AcUiLlmSettingsTab = {
    id: 'general',
    label: () => flowT('settingsTabGeneral'),
    content: createGeneralTab
  }
  return mod.AcUiLlmSettingsDialog.open({
    host,
    layout: 'stacked',
    title: () => flowT('settings'),
    tabs: [general],
    llmTabLabel: () => flowT('settingsTabLlm'),
    initialTabId,
    onBack: () => undefined,
    backLabel: () => flowT('settingsBack')
  })
}

/**
 * Loads config and subscribes to later changes.
 *
 * @returns A function that removes the subscription.
 */
export async function subscribeLlmConfig(
  listener: (config: AcApLlmConfig) => void
): Promise<() => void> {
  const mod = await llmPlugin()
  listener(await mod.acapLlmLoadConfig())
  const dispose = mod.acapLlmOnConfigChange(config => listener(config))
  return () => dispose?.()
}
