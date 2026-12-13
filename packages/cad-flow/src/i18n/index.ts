import { AcApI18n, type AcApLocale } from '@mlightcad/cad-simple-viewer'
import { type Ref, ref } from 'vue'

import {
  flowEn,
  type FlowMessageKey,
  type FlowMessages,
  flowMessagesByLocale
} from './messages.js'

/** Reactive locale used by the Vue UI. */
export const flowLocale: Ref<AcApLocale> = ref(detectLocale())

/** Native-language labels for the locale picker, shared by its host views. */
export const flowLocaleOptions: ReadonlyArray<{
  value: AcApLocale
  label: string
}> = [
  { value: 'en', label: 'English' },
  { value: 'zh', label: '中文' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'tr', label: 'Türkçe' },
  { value: 'cs', label: 'Čeština' },
  { value: 'ar', label: 'العربية' }
]

function detectLocale(): AcApLocale {
  const value = navigator.language.slice(0, 2).toLowerCase()
  return value in flowMessagesByLocale ? (value as AcApLocale) : 'en'
}

/**
 * Registers cad-flow messages in the framework-agnostic registry so the
 * settings dialog and the Vue UI share one locale.
 */
export function registerFlowI18n(): void {
  for (const locale of Object.keys(flowMessagesByLocale) as AcApLocale[]) {
    AcApI18n.mergeLocaleMessage(locale, {
      main: { flow: flowMessagesByLocale[locale] }
    })
  }
  AcApI18n.setCurrentLocale(flowLocale.value)
}

/**
 * Translates one cad-flow string in the current locale. `{name}` placeholders
 * are replaced from `params`, so counts never have to be baked into a message.
 */
export function flowT(
  key: FlowMessageKey,
  params?: Record<string, string | number>
): string {
  const messages: FlowMessages =
    flowMessagesByLocale[flowLocale.value] ?? flowEn
  const text = messages[key] ?? flowEn[key]
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (_match, name: string) =>
    String(params[name] ?? '')
  )
}

/** Changes the UI locale for both the Vue app and AcApI18n. */
export function setFlowLocale(locale: AcApLocale): void {
  flowLocale.value = locale
  AcApI18n.setCurrentLocale(locale)
}
