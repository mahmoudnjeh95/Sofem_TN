import { LANGS, setLang, type Lang } from '../i18n'
import { api, getSession, setOnSignIn } from './api'

const PICKED = 'sofem-lang-picked'
const save = (l: Lang) => void api('/api/auth/langue', { method: 'PUT', body: { langue: l } }).catch(() => {})   // the screen has changed already

/** The person picks a language: kept with their account, so it follows them to any device. */
export function chooseLang(l: Lang) {
  setLang(l)
  if (getSession()) save(l)
  else sessionStorage.setItem(PICKED, l)
}

/** After signing in: the language just picked on the sign-in screen wins and is kept, else the account's one applies. */
export function langAfterSignIn(langue: string | null | undefined) {
  const picked = sessionStorage.getItem(PICKED) as Lang | null
  sessionStorage.removeItem(PICKED)
  if (picked && LANGS.includes(picked)) { if (picked !== langue) save(picked) }
  else if (langue && LANGS.includes(langue as Lang)) setLang(langue as Lang)
}
setOnSignIn(langAfterSignIn)
