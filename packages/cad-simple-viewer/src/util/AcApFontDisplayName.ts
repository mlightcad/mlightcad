import type { AcApLocale } from '../i18n/AcApI18n.js'

const HANGUL = /[\u1100-\u11ff\uac00-\ud7af]/
const KANA = /[\u3040-\u30ff\uff66-\uff9f]/
const HAN = /[\u3400-\u9fff\uf900-\ufaff]/
const LATIN = /[A-Za-z]/

/**
 * Picks the catalog alias that best matches the current UI language.
 *
 * Font catalogs list one face under several names, for example
 * `simsun`, `宋体`, and `MS Gothic`. The replacement list should show
 * the alias a reader of `locale` recognizes, while callers still load
 * the canonical face name separately.
 *
 * Preference order:
 * - `zh`: a Han alias with no kana or Hangul (`宋体`)
 * - `ja`: an alias containing kana (`ＭＳ ゴシック`)
 * - `ko`: an alias containing Hangul (`맑은고딕`)
 * - other locales, and any locale with no script match: a readable
 *   Latin alias (`FangSong`, `MS Gothic`) when the catalog has one
 * - otherwise the first non-empty catalog name
 *
 * @param names - Catalog aliases for one font face
 * @param locale - Current UI locale
 * @returns Display name, or an empty string when `names` is empty
 */
export function acapPickFontDisplayName(
  names: readonly string[],
  locale: AcApLocale | string
): string {
  const aliases = names.map(name => name.trim()).filter(Boolean)
  if (aliases.length === 0) return ''

  const language = locale.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  const localized = aliases.find(alias => aliasMatchesLocale(alias, language))
  if (localized) return localized

  const readableLatin = aliases.find(isReadableLatinAlias)
  return readableLatin ?? aliases[0]
}

function aliasMatchesLocale(alias: string, language: string): boolean {
  if (language === 'zh') {
    return HAN.test(alias) && !KANA.test(alias) && !HANGUL.test(alias)
  }
  if (language === 'ja') return KANA.test(alias)
  if (language === 'ko') return HANGUL.test(alias)
  return false
}

function isReadableLatinAlias(alias: string): boolean {
  if (!LATIN.test(alias)) return false
  if (HANGUL.test(alias) || KANA.test(alias) || HAN.test(alias)) return false
  return /\s/.test(alias) || /[A-Z]/.test(alias)
}
