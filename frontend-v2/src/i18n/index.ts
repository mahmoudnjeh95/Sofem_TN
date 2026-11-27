import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import fr from './fr.json'
import en from './en.json'

export type Lang = 'fr' | 'en'
const KEY = 'sofem-lang'
const saved = (typeof localStorage !== 'undefined' && (localStorage.getItem(KEY) as Lang)) || 'fr'

i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, en: { translation: en } },
  lng: saved,
  fallbackLng: 'fr',
  interpolation: { escapeValue: false },
  keySeparator: false,
})

export function setLang(l: Lang) {
  localStorage.setItem(KEY, l)
  void i18n.changeLanguage(l)
}
export { useTranslation as useT } from 'react-i18next'
export default i18n
