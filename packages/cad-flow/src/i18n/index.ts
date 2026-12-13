import { AcApI18n, type AcApLocale } from '@mlightcad/cad-simple-viewer'
import { type Ref,ref } from 'vue'

import {
  flowEn,
  type FlowMessageKey,
  type FlowMessages,
  flowMessagesByLocale
} from './messages.js'

/** Namespace of the cad-flow UI strings in {@link AcApI18n}. */
export const FLOW_I18N_PREFIX = 'main.flow'

/** Reactive locale used by the Vue UI. */
export const flowLocale: Ref<AcApLocale> = ref(detectLocale())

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

/** Translates one cad-flow string in the current locale. */
export function flowT(key: FlowMessageKey): string {
  const messages: FlowMessages =
    flowMessagesByLocale[flowLocale.value] ?? flowEn
  return messages[key] ?? flowEn[key]
}

/** Changes the UI locale for both the Vue app and AcApI18n. */
export function setFlowLocale(locale: AcApLocale): void {
  flowLocale.value = locale
  AcApI18n.setCurrentLocale(locale)
}
