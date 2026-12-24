// API client. Shares localStorage keys (token, role, nom, prenom, operateur_id) with the legacy UI so a
// login in either UI works in both.

import { reportTruncated } from './truncation'
import { reportFailed, reportSaved } from './saved'

export type Session = { token: string; role: string; nom: string; prenom: string; operateur_id: string | number | null; username?: string }

export class ApiError extends Error {
  status: number
  code?: string
  mfaRequired = false
  /** Set when sign-in succeeded but a new password must be chosen first (signed, single-use, 10 min). */
  setupToken?: string
  /** Set when the role must use MFA and the account has none yet: a signed token that opens the self-service enrolment. */
  mfaSetupToken?: string
  retryAfter?: number
  /** X-Request-ID of the failed request: quote it to find the matching server log line and Sentry event. */
  requestId?: string
  body: unknown
  constructor(message: string, status: number, body: unknown) {
    super(message)
    this.status = status
    this.body = body
  }
}

const KEYS = ['token', 'role', 'nom', 'prenom', 'operateur_id', 'username'] as const

// Cookie sessions: the JWT lives in an httpOnly cookie the page cannot read (backend/session_cookie.py). localStorage then holds
// only the profile and this marker; `token` stays empty. A bearer token stored by the legacy UI or an old session still works.
const COOKIE_MARK = 'sofem-cookie-session'
const COOKIE_MODE = { 'X-Session-Mode': 'cookie' }
const readCookie = (name: string) => document.cookie.split('; ').find((c) => c.startsWith(name + '='))?.slice(name.length + 1) ?? ''

/** Headers that authenticate a request: the bearer token if there is one, else the CSRF echo that goes with the session cookie. */
export function authHeaders(method = 'GET'): Record<string, string> {
  const token = localStorage.getItem('token')
  if (token) return { Authorization: `Bearer ${token}` }
  const csrf = readCookie('sofem_csrf')
  return csrf && method.toUpperCase() !== 'GET' ? { 'X-CSRF-Token': csrf } : {}
}

export function getSession(): Session | null {
  const token = localStorage.getItem('token') ?? ''
  if (!token && !localStorage.getItem(COOKIE_MARK)) return null
  return {
    token,
    role: localStorage.getItem('role') ?? '',
    nom: localStorage.getItem('nom') ?? '',
    prenom: localStorage.getItem('prenom') ?? '',
    operateur_id: localStorage.getItem('operateur_id') || null,
    username: localStorage.getItem('username') || undefined,
  }
}
/** Who is signed in, '' for nobody: tells one person's drafts and cached data from another's. */
export const userKey = (s: Session | null): string => (s ? (s.username || [s.prenom, s.nom].filter(Boolean).join('.')).trim().toLowerCase() : '')
/** Did another tab change the session? (key of a `storage` event; null = everything was cleared) */
export const isSessionKey = (k: string | null) => k === null || k === COOKIE_MARK || (KEYS as readonly string[]).includes(k)

export function saveSession(s: Session) {
  for (const k of KEYS) {
    if (k === 'token' && !s.token) localStorage.removeItem('token')      // cookie session: nothing readable to keep
    else localStorage.setItem(k, String(s[k] ?? ''))
  }
  if (s.token) localStorage.removeItem(COOKIE_MARK)
  else localStorage.setItem(COOKIE_MARK, '1')
}
export function clearSession() {
  for (const k of KEYS) localStorage.removeItem(k)
  localStorage.removeItem(COOKIE_MARK)
}

type Listener = () => void
const listeners = new Set<Listener>()
/** Subscribe to "session expired" events. Returns an unsubscribe function. */
export function onUnauthorized(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

type Opts = {
  method?: string
  body?: unknown
  params?: Record<string, string | number | boolean | null | undefined>
  /** Wrong credentials are 401 too; skip the session-expired handling. */
  noAuthRedirect?: boolean
  signal?: AbortSignal
  /** POST only: send this Idempotency-Key instead of the automatic one; `false` sends none. */
  idempotencyKey?: string | false
  /** Sign-in calls: ask for the session as an httpOnly cookie (the response then carries no token). */
  cookieSession?: boolean
  /** Edits: the document `version` this edit was made from (sent as If-Match). A newer saved version answers 409 VERSION_CONFLICT. */
  ifMatch?: number | null
}

// ── Idempotency-Key ─────────────────────────────────────────────────────────────────────────────
// Every POST to /api/* carries an Idempotency-Key so the server runs a given action at most once.
// The same request (method + url + body) keeps ONE key while a call is in flight (double click) and for
// KEEP_MS after a call that got no usable answer (lost connection, 502/503/504), so a retry of that very
// action is recognised. Once the server has answered, the key is dropped: the next click is a new action.
const KEEP_MS = 120_000
type KeyEntry = { key: string; inflight: number; keepUntil: number }
const keys = new Map<string, KeyEntry>()

export const newKey = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`

function takeKey(sig: string): KeyEntry {
  const now = Date.now()
  for (const [k, e] of keys) if (e.inflight === 0 && e.keepUntil < now) keys.delete(k)   // forget stale entries
  let e = keys.get(sig)
  if (!e) { e = { key: newKey(), inflight: 0, keepUntil: 0 }; keys.set(sig, e) }
  e.inflight++
  return e
}
function giveKey(sig: string, e: KeyEntry, answered: boolean) {
  e.inflight--
  if (answered) { if (e.inflight === 0) keys.delete(sig) } else e.keepUntil = Date.now() + KEEP_MS
}
const wantsKey = (method: string, url: string) => method === 'POST' && url.startsWith('/api/') && !url.startsWith('/api/auth/')

function messageOf(body: any, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback
  // HTTPException(detail={...}) reaches us nested: {error: {code, error}} and/or {detail: {code, error|message}}.
  const nested = (v: any): string | undefined => (v && typeof v === 'object' ? (typeof v.error === 'string' ? v.error : typeof v.message === 'string' ? v.message : undefined) : undefined)
  if (typeof body.error === 'string' && body.error) return body.error
  const fromError = nested(body.error)
  if (fromError) return fromError
  if (typeof body.detail === 'string' && body.detail) return body.detail
  const fromDetail = nested(body.detail)
  if (fromDetail) return fromDetail
  if (Array.isArray(body.detail) && body.detail[0]?.msg) return String(body.detail[0].msg)
  return fallback
}

/** Remember the current page, so that signing in again comes back to it. */
export function rememberPage() {
  const here = window.location.pathname.replace(/^\/app/, '') + window.location.search
  if (!here.startsWith('/login')) sessionStorage.setItem('sofem-return-to', here || '/')
}

function expire() {
  clearSession()
  rememberPage()
  listeners.forEach((l) => l())
}

export async function toError(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => null)
  const e = new ApiError(messageOf(body, `Erreur ${res.status}`), res.status, body)
  // The backend sends a generic top-level code (HTTP_400…) next to the specific nested one: prefer the specific.
  e.code = (body as any)?.error?.code ?? (body as any)?.detail?.code ?? (body as any)?.code
  e.mfaRequired = !!(body as any)?.detail?.mfa_required
  if ((body as any)?.detail?.password_setup_required) e.setupToken = String((body as any).detail.setup_token ?? '')
  if ((body as any)?.detail?.mfa_setup_required) e.mfaSetupToken = String((body as any).detail.mfa_setup_token ?? '')
  const ra = res.headers.get('Retry-After')
  if (ra) e.retryAfter = Number(ra)
  const rid = res.headers.get('X-Request-ID') || (body as any)?.request_id
  if (rid) {
    e.requestId = String(rid)
    // Server faults (not the user's mistake) show their reference wherever the message is shown, so a report can quote it.
    if (res.status >= 500) e.message = `${e.message} (réf. ${e.requestId})`
  }
  return e
}

export type ApiMeta<T> = { data: T; /** X-Total-Count header (paginated list endpoints), null when absent. */ total: number | null; headers: Headers }

/** Like `api`, but also exposes the response headers: the total row count of a paginated list (X-Total-Count). */
export async function apiWithMeta<T = unknown>(path: string, opts: Opts = {}): Promise<ApiMeta<T>> {
  let url = path
  if (opts.params) {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(opts.params)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
    const s = qs.toString()
    if (s) url += (url.includes('?') ? '&' : '?') + s
  }
  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET')
  const headers: Record<string, string> = { ...authHeaders(method), ...(opts.cookieSession ? COOKIE_MODE : {}) }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.ifMatch != null) headers['If-Match'] = `"${opts.ifMatch}"`
  const payload = opts.body !== undefined ? JSON.stringify(opts.body) : undefined

  let sig = ''
  let entry: KeyEntry | undefined
  if (opts.idempotencyKey !== false && wantsKey(method, url)) {
    if (typeof opts.idempotencyKey === 'string') headers['Idempotency-Key'] = opts.idempotencyKey
    else {
      sig = `${method} ${url} ${payload ?? ''}`
      entry = takeKey(sig)
      headers['Idempotency-Key'] = entry.key
    }
  }
  let res: Response
  try {
    res = await fetch(url, { method, headers, body: payload, signal: opts.signal })
  } catch (e) {
    if (entry) giveKey(sig, entry, false)
    if (!opts.signal?.aborted) reportFailed(method, url, (e as Error).message)
    throw e
  }
  if (entry) giveKey(sig, entry, ![502, 503, 504].includes(res.status))
  if (!res.ok) {
    if (res.status === 401 && !opts.noAuthRedirect) expire()
    const error = await toError(res)
    reportFailed(method, url, error.message)
    throw error
  }
  const raw = res.headers?.get?.('X-Total-Count')
  const total = raw != null && raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null
  // The server cut this list at its default size: tell the user, never show a partial list as the whole one.
  if (res.headers?.get?.('X-Truncated') === 'true') reportTruncated({ path: url.split('?')[0], total })
  const data = (res.status === 204 ? undefined : await res.json().catch(() => undefined)) as T
  reportSaved(method, url, res.status, data, opts.body)
  return { data, total, headers: res.headers }
}

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  return (await apiWithMeta<T>(path, opts)).data
}

/** multipart/form-data request (file uploads). The browser sets the boundary header itself. */
export async function apiForm<T = unknown>(path: string, form: FormData, method = 'POST'): Promise<T> {
  const res = await fetch(path, { method, headers: authHeaders(method), body: form })
  if (!res.ok) {
    if (res.status === 401) expire()
    const error = await toError(res)
    reportFailed(method, path, error.message)
    throw error
  }
  const data = (await res.json().catch(() => undefined)) as T
  reportSaved(method, path, res.status, data)
  return data
}

type LoginResponse = Omit<Session, 'token'> & { token?: string; operateur_id: number | null; langue?: string | null }
const profileOf = (r: LoginResponse): Session => ({ token: r.token ?? '', role: r.role, nom: r.nom, prenom: r.prenom, operateur_id: r.operateur_id, username: r.username ?? undefined })
/** Told once per sign-in, with the language of the account (lib/lang.ts listens: importing it here would be a loop). */
let onSignIn: (langue: string | null | undefined) => void = () => {}
export const setOnSignIn = (fn: typeof onSignIn) => { onSignIn = fn }
function startSession(r: LoginResponse): Session {
  const s = profileOf(r)
  saveSession(s)
  onSignIn(r.langue)
  return s
}

/** Username + password sign-in. Throws ApiError with mfaRequired or setupToken set for the follow-up steps. */
export async function login(username: string, password: string, extra: { mfaCode?: string } = {}): Promise<Session> {
  const r = await api<LoginResponse>('/api/auth/login', {
    method: 'POST',
    noAuthRedirect: true,
    cookieSession: true,
    body: { username: username.trim(), password, mfa_code: extra.mfaCode || null },
  })
  return startSession(r)
}

/** Second sign-in step when the account must choose a new password. */
export async function setupPassword(setupToken: string, newPassword: string): Promise<Session> {
  const r = await api<LoginResponse>('/api/auth/password/setup', {
    method: 'POST',
    noAuthRedirect: true,
    cookieSession: true,
    body: { setup_token: setupToken, new_password: newPassword },
  })
  return startSession(r)
}

/** Last step of an enrolment that a sign-in asked for: confirms the code, and returns the session (NOT stored yet: the
 *  app shows the backup codes first, then calls `adoptSession`) with the backup codes, shown once. */
export async function mfaSetupFinish(setupToken: string, code: string): Promise<{ session: Session; backupCodes: string[] }> {
  const r = await api<LoginResponse & { backup_codes: string[] }>('/api/auth/mfa/setup/finish', { method: 'POST', noAuthRedirect: true, cookieSession: true, body: { setup_token: setupToken, code } })
  return { session: profileOf(r), backupCodes: r.backup_codes }
}

/** Changing one's own password ends every older session. The server renews this one: by cookie, or (bearer sessions) with a new token to store. */
export function keepSession(r: { token?: string } | undefined) {
  if (r?.token && localStorage.getItem('token')) localStorage.setItem('token', r.token)
}

/** The signed-in user changes their own password. */
export async function changePassword(currentPassword: string, newPassword: string) {
  const r = await api<{ message: string; token?: string }>('/api/auth/password/change', {
    method: 'POST',
    noAuthRedirect: true,
    body: { current_password: currentPassword, new_password: newPassword },
  })
  keepSession(r)
  return r
}

export function logout() {
  // Ends the cookie session on the server (best effort: the cookie also expires by itself). Sent before the local state is cleared.
  void fetch('/api/auth/logout', { method: 'POST', headers: authHeaders('POST') }).catch(() => undefined)
  clearSession()
  // After an explicit sign-out the app root shows the sign-in form, not the welcome page.
  sessionStorage.setItem('sofem-signed-out', '1')
  listeners.forEach((l) => l())
}

/** Types a browser renders without running script; anything else (HTML, SVG, XML, unknown…) must never open inline. */
const INLINE_SAFE = /^(application\/pdf|image\/(png|jpe?g|gif|webp|bmp))$/
const fileNameOf = (res: Response) => {
  const cd = res.headers.get('content-disposition') ?? ''
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i) ?? cd.match(/filename="?([^";]+)"?/i)
  try { return m ? decodeURIComponent(m[1]).replace(/[\\/]/g, '_') : 'document' } catch { return 'document' }
}

/** Download a file from an authenticated endpoint (POST with `body`, else GET), always as inert bytes. */
export async function downloadFile(url: string, body?: unknown): Promise<void> {
  const headers: Record<string, string> = authHeaders(body !== undefined ? 'POST' : 'GET')
  const form = body instanceof FormData
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json'
  const res = await fetch(url, { method: body !== undefined ? 'POST' : 'GET', headers, body: form ? body : body !== undefined ? JSON.stringify(body) : undefined })
  if (!res.ok) throw await toError(res)
  const blob = await res.blob()
  const href = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = href
  a.download = fileNameOf(res)
  a.rel = 'noopener'
  a.click()
  setTimeout(() => URL.revokeObjectURL(href), 120_000)
}

/**
 * Open a document from an authenticated endpoint. The token travels in a header, never in the URL.
 * A blob URL runs in the app's origin, so only PDFs and raster images are shown inline; any other type (e.g. an
 * uploaded "receipt" that is really HTML) is downloaded as inert bytes instead of being rendered.
 */
export async function openDocument(url: string, target = '_blank'): Promise<void> {
  const win = window.open('', target) // opened synchronously so popup blockers allow it
  win?.document.write('<p style="font-family:sans-serif">…</p>')
  try {
    const res = await fetch(url, { headers: authHeaders() })
    if (!res.ok) throw await toError(res)
    const blob = await res.blob()
    if (!INLINE_SAFE.test(blob.type.split(';')[0].trim().toLowerCase())) {
      win?.close()
      const href = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }))
      const a = document.createElement('a')
      a.href = href
      a.download = fileNameOf(res)
      a.rel = 'noopener'
      a.click()
      setTimeout(() => URL.revokeObjectURL(href), 120_000)
      return
    }
    const href = URL.createObjectURL(blob)
    if (win) win.location.href = href
    else window.open(href, target)
    setTimeout(() => URL.revokeObjectURL(href), 120_000)
  } catch (e) {
    win?.close()
    throw e
  }
}
