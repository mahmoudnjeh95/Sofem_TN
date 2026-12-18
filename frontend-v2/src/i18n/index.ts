import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import fr from './fr.json'
import en from './en.json'
import ar from './ar.json'

export type Lang = 'fr' | 'en' | 'ar'
export const LANGS: Lang[] = ['fr', 'en', 'ar']
/** Switcher labels, each in its own language. */
export const LANG_LABEL: Record<Lang, string> = { fr: 'FR', en: 'EN', ar: 'عربي' }
const KEY = 'sofem-lang'
const stored = typeof localStorage !== 'undefined' ? (localStorage.getItem(KEY) as Lang | null) : null
const saved: Lang = stored && LANGS.includes(stored) ? stored : 'fr'

/** Resolves "(s)" after interpolation: "1 ligne(s) importée(s), 3 rapprochée(s)" → "1 ligne importée, 3 rapprochées".
 *  Each "(s)" follows the closest number written before it (French: 0 and 1 are singular; English: only 1). */
export function resolvePlurals(value: string, lang: string, fallback?: number): string {
  if (!value.includes('(')) return value
  let last: number | undefined = fallback
  return value.replace(/(\d[\d   ]*(?:[.,]\d+)?)|\((s|es|x)\)/g, (m, num?: string, suf?: string) => {
    if (num !== undefined) { last = Number(num.replace(/[\s  ]/g, '').replace(',', '.')); return m }
    if (last === undefined || !Number.isFinite(last)) return m
    const plural = lang === 'en' ? Math.abs(last) !== 1 : Math.abs(last) >= 2   // Arabic texts carry no "(s)"
    return plural ? (suf as string) : ''
  })
}

const pluralS = {
  type: 'postProcessor' as const,
  name: 'plural-s',
  process(value: string, _key: string | string[], options: Record<string, unknown>) {
    if (typeof value !== 'string') return value
    const raw = options?.n ?? options?.count
    const n = raw === undefined ? undefined : Number(raw)
    return resolvePlurals(value, i18n.language, Number.isFinite(n) ? n : undefined)
  },
}

i18n.use(initReactI18next).use(pluralS).init({
  postProcess: ['plural-s'],
  resources: { fr: { translation: fr }, en: { translation: en }, ar: { translation: ar } },
  lng: saved,
  fallbackLng: 'fr',
  interpolation: { escapeValue: false },
  keySeparator: false,
})

/** Arabic reads right to left: the whole page follows (<html dir="rtl" lang="ar">). */
export function applyDir(l: string) {
  if (typeof document === 'undefined') return
  document.documentElement.lang = l
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'
}
applyDir(saved)
i18n.on('languageChanged', applyDir)

export function setLang(l: Lang) {
  localStorage.setItem(KEY, l)
  void i18n.changeLanguage(l)
}
export { useTranslation as useT } from 'react-i18next'
export default i18n
