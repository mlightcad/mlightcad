import type { AcApLlmConfig } from '@mlightcad/cad-llm-plugin'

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

/** Opens the shared settings dialog as a full page over `host`. */
export async function openLlmSettings(host: HTMLElement): Promise<void> {
  const [mod, { AcApI18n }] = await Promise.all([
    llmPlugin(),
    import('@mlightcad/cad-simple-viewer')
  ])
  const back = AcApI18n.t('main.flow.settingsBack', { fallback: 'Back' })
  return mod.AcUiLlmSettingsDialog.open({
    host,
    layout: 'stacked',
    onBack: () => undefined,
    backLabel: back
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
