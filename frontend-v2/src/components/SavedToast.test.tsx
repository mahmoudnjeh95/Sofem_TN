import { act, render, screen } from '@testing-library/react'
import { api } from '../lib/api'
import { mockApi } from '../test/mockApi'
import { SETTLE_MS, SHOW_MS, SavedToast } from './SavedToast'

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => vi.useRealTimers())
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

test('says saved (with the number) after a write, then goes away', async () => {
  mockApi({ 'POST /api/devis': { id: 1, numero: 'DEV-7' } })
  render(<SavedToast />)
  await act(() => api('/api/devis', { body: {} }))
  await wait(SETTLE_MS)
  expect(screen.getByText('Enregistré — DEV-7')).toBeInTheDocument()
  await wait(SHOW_MS)
  expect(screen.queryByText(/Enregistré/)).toBeNull()
})

test('says deleted after a delete', async () => {
  mockApi({ 'DELETE /api/clients/1': {} })
  render(<SavedToast />)
  await act(() => api('/api/clients/1', { method: 'DELETE' }))
  await wait(SETTLE_MS)
  expect(screen.getByText('Supprimé')).toBeInTheDocument()
})

test('stays quiet for reads, previews and failed writes', async () => {
  mockApi({ 'GET /api/clients': [], 'POST /api/echeanciers/preview': {} })
  render(<SavedToast />)
  await act(() => api('/api/clients'))
  await act(() => api('/api/echeanciers/preview', { body: {} }))
  await act(() => api('/api/nothing', { body: {} }).catch(() => undefined))
  await wait(SETTLE_MS)
  expect(screen.queryByText(/Enregistré/)).toBeNull()
})

test("leaves the page's own message alone", async () => {
  mockApi({ 'POST /api/devis': {} })
  const Page = ({ msg }: { msg: string }) => <>{msg && <p role="status" className="bg-success-bg">{msg}</p>}<SavedToast /></>
  const { rerender } = render(<Page msg="" />)
  await act(() => api('/api/devis', { body: {} }))
  rerender(<Page msg="Devis envoyé" />)
  await wait(SETTLE_MS)
  expect(screen.queryByText('Enregistré')).toBeNull()
})

test("repeats the page's message when it is scrolled out of sight", async () => {
  mockApi({ 'POST /api/devis': {} })
  const Page = ({ msg }: { msg: string }) => <>{msg && <p role="status" className="bg-success-bg">{msg}</p>}<SavedToast /></>
  const { rerender } = render(<Page msg="" />)
  await act(() => api('/api/devis', { body: {} }))
  rerender(<Page msg="Devis envoyé" />)
  screen.getByText('Devis envoyé').getBoundingClientRect = () => ({ top: -200, bottom: -150 }) as DOMRect
  await wait(SETTLE_MS)
  expect(screen.getAllByText('Devis envoyé')).toHaveLength(2)
})
