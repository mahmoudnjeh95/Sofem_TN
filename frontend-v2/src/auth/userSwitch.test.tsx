import { useEffect } from 'react'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider, useQuery, type QueryClient } from '@tanstack/react-query'
import { AuthProvider } from './AuthProvider'
import { useAuth, type Ctx } from './authContext'
import { api, changePassword, clearSession, getSession, saveSession } from '../lib/api'
import { createQueryClient } from '../lib/queryClient'
import { useDraft } from '../lib/useDraft'
import { fail, mockApi } from '../test/mockApi'

const who = (username: string, role = 'MANAGER') => ({ token: 'tok-' + username, role, nom: username, prenom: 'X', operateur_id: null, username })
let auth: Ctx
let qc: QueryClient
function Probe() {
  const ctx = useAuth()
  useEffect(() => { auth = ctx })
  const q = useQuery({ queryKey: ['salaries'], queryFn: () => api<string>('/api/salaries'), enabled: !!ctx.session })
  return <p>{ctx.session ? `${ctx.session.username}: ${q.data ?? '…'}` : 'signed out'}</p>
}
function open() {
  qc = createQueryClient({ retry: false })
  render(<QueryClientProvider client={qc}><AuthProvider><Probe /></AuthProvider></QueryClientProvider>)
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
afterEach(() => vi.unstubAllGlobals())

test('what one person loaded is gone when another signs in on the same screen', async () => {
  saveSession(who('amel'))
  mockApi({ 'GET /api/salaries': () => (getSession()?.username === 'amel' ? 'secret' : fail(403, 'Accès refusé')), 'POST /api/auth/logout': {} })
  open()
  expect(await screen.findByText('amel: secret')).toBeInTheDocument()
  act(() => auth.signOut())
  expect(screen.getByText('signed out')).toBeInTheDocument()
  expect(qc.getQueryData(['salaries'])).toBeUndefined()
  act(() => auth.adoptSession(who('bilel')))
  await waitFor(() => expect(qc.isFetching()).toBe(0))
  expect(screen.getByText('bilel: …')).toBeInTheDocument()
})

test('an expired session also empties the cache', async () => {
  saveSession(who('amel'))
  let expired = false
  mockApi({ 'GET /api/salaries': () => (expired ? fail(401, 'expiré') : 'secret') })
  open()
  await screen.findByText('amel: secret')
  expired = true
  await act(async () => { await api('/api/salaries').catch(() => undefined) })
  expect(screen.getByText('signed out')).toBeInTheDocument()
  expect(qc.getQueryData(['salaries'])).toBeUndefined()
})

test('another tab signing in as somebody else changes this tab too', async () => {
  saveSession(who('amel'))
  mockApi({ 'GET /api/salaries': () => (getSession()?.username === 'amel' ? 'secret' : 'other') })
  open()
  await screen.findByText('amel: secret')
  saveSession(who('bilel'))
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'username' })) })
  expect(await screen.findByText('bilel: other')).toBeInTheDocument()
})

test('a password change keeps this device signed in with the new session', async () => {
  saveSession(who('amel'))
  mockApi({ 'POST /api/auth/password/change': { message: 'ok', token: 'fresh' } })
  await changePassword('a', 'b')
  expect(getSession()?.token).toBe('fresh')
})
test('a password change in a cookie session stores nothing readable', async () => {
  saveSession({ ...who('amel'), token: '' })
  mockApi({ 'POST /api/auth/password/change': { message: 'ok' } })
  await changePassword('a', 'b')
  expect(getSession()?.token).toBe('')
})

describe('drafts belong to the person who typed them', () => {
  const type = (v: string) => { const h = renderHook(({ x }) => useDraft(x, { key: 'bc:new' }), { initialProps: { x: '' } }); h.rerender({ x: v }); return h }
  const offered = () => { const h = renderHook(() => useDraft('', { key: 'bc:new' })); const d = h.result.current.draft; h.unmount(); return d }
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  test('not offered to somebody else, still there for its author, and one does not overwrite the other', () => {
    saveSession(who('amel'))
    const h = type('from amel'); act(() => { vi.advanceTimersByTime(1000) }); h.unmount()
    clearSession(); saveSession(who('bilel'))
    expect(offered()).toBeNull()
    const b = type('from bilel'); act(() => { vi.advanceTimersByTime(1000) }); b.unmount()
    clearSession(); saveSession(who('amel'))
    expect(offered()).toBe('from amel')
  })
  test('the last keystrokes before the session ends are kept', () => {
    saveSession(who('amel'))
    const h = type('typed just now')
    clearSession(); h.unmount()                      // expiry: the session goes first, then the page
    saveSession(who('amel'))
    expect(offered()).toBe('typed just now')
  })
  test('a draft from before owners existed is not offered to anyone signed in', () => {
    localStorage.setItem('sofem-draft:bc:new', JSON.stringify({ v: 'whose?', at: Date.now() }))
    saveSession(who('bilel'))
    expect(offered()).toBeNull()
  })
})
