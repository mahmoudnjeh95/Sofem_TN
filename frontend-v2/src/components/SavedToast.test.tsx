import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { api } from '../lib/api'
import { mockApi, fail } from '../test/mockApi'
import { Flash } from './Flash'
import { SETTLE_MS, SHOW_MS, SavedToast } from './SavedToast'

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => vi.useRealTimers())
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const setup = (ui = <SavedToast />) => render(ui, { wrapper: MemoryRouter })

test('names what was created, then goes away', async () => {
  mockApi({ 'POST /api/devis': () => new Response(JSON.stringify({ numero: 'DEV-7' }), { status: 201 }) })
  setup()
  await act(() => api('/api/devis', { body: {} }))
  await wait(SETTLE_MS)
  expect(screen.getByRole('status')).toHaveTextContent('Devis DEV-7 — Création effectuée')
  await wait(SHOW_MS)
  expect(screen.queryByRole('status')).toBeNull()
})

test('names a deletion and a cancellation', async () => {
  mockApi({ 'DELETE /api/clients/1': {}, 'POST /api/avoirs/2/annuler': {} })
  setup()
  await act(() => api('/api/clients/1', { method: 'DELETE' }))
  await wait(SETTLE_MS)
  expect(screen.getByRole('status')).toHaveTextContent('Client — Suppression effectuée')
  await act(() => api('/api/avoirs/2/annuler', { body: {} }))
  await wait(SETTLE_MS)
  expect(screen.getByRole('status')).toHaveTextContent('Avoir — Annulation effectuée')
})

test('a change of status says what it means', async () => {
  mockApi({ 'PUT /api/of/4': {} })
  setup()
  await act(() => api('/api/of/4', { method: 'PUT', body: { statut: 'APPROVED' } }))
  await wait(SETTLE_MS)
  expect(screen.getByRole('status')).toHaveTextContent('Ordre de fabrication — Approbation effectuée')
})

test('a failure says why and stays until closed', async () => {
  mockApi({ 'POST /api/devis': fail(400, 'Client obligatoire') })
  setup()
  await act(() => api('/api/devis', { body: {} }).catch(() => undefined))
  await wait(SETTLE_MS + SHOW_MS)
  expect(screen.getByRole('alert')).toHaveTextContent('Échec : Client obligatoire')
  fireEvent.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('stays quiet for reads and previews', async () => {
  mockApi({ 'GET /api/clients': [], 'POST /api/echeanciers/preview': {} })
  setup()
  await act(() => api('/api/clients'))
  await act(() => api('/api/echeanciers/preview', { body: {} }))
  await wait(SETTLE_MS)
  expect(screen.queryByRole('status')).toBeNull()
})

test("shows the page's own words, once, with its link", async () => {
  mockApi({ 'POST /api/devis': {} })
  const Page = ({ msg }: { msg: string }) => <><Flash text={msg} link={msg ? { to: '/x', label: 'Voir' } : null} /><SavedToast /></>
  const { rerender } = setup(<Page msg="" />)
  await act(() => api('/api/devis', { body: {} }))
  rerender(<Page msg="Devis envoyé" />)
  await wait(SETTLE_MS)
  expect(screen.getAllByText(/Devis envoyé/)).toHaveLength(1)
  expect(screen.getByRole('link', { name: 'Voir' })).toBeInTheDocument()
})

test('without the message area a page message stays in the page', () => {
  setup(<Flash text="Enregistré ici" />)
  expect(screen.getByRole('status')).toHaveTextContent('Enregistré ici')
})
