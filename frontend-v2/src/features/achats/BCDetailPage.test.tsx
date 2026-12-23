import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { BC } from './bcFixtures'
import { BCDetailPage } from './BCDetailPage'

const mount = () => renderWithProviders(<Routes><Route path="/purchasing/orders/:id" element={<BCDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes>, '/purchasing/orders/14')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows supplier, dates, notes and lines', async () => {
  mockApi({ 'GET /api/achats/bc/14': BC })
  mount()
  expect(await screen.findByRole('heading', { name: /BC-0014/ })).toBeInTheDocument()
  expect(screen.getByText('Aciers du Sahel')).toBeInTheDocument()
  expect(screen.getByText('Tôle acier S355 10 mm')).toBeInTheDocument()
  expect(screen.getByText('Urgent')).toBeInTheDocument()
  expect(screen.getByText('Brouillon')).toBeInTheDocument()
})
test('a draft is sent with the status in the query string, and the user learns a receipt was created', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/bc/14': BC, 'PUT /api/achats/bc/14/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Envoyer au fournisseur' }))
  expect(await screen.findByRole('status')).toHaveTextContent('le bon de réception a été créé')
  expect(calls.find((c) => c.method === 'PUT')!.url).toContain('statut=ENVOYE')
})
test('a refusal to send is shown', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/bc/14': BC, 'PUT /api/achats/bc/14/statut': () => fail(400, 'Transition invalide: ENVOYE → ENVOYE') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Envoyer au fournisseur' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Transition invalide')
})
test('a sent order can be cancelled only with a reason', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/bc/14': { ...BC, statut: 'ENVOYE' }, 'PUT /api/achats/bc/14/cancel': { ok: true } })
  mount()
  expect(screen.queryByRole('button', { name: 'Envoyer au fournisseur' })).toBeNull()
  await u.click(await screen.findByRole('button', { name: 'Annuler le bon de commande' }))
  await u.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le motif d’annulation.')
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  await u.type(screen.getByLabelText('Motif d’annulation (obligatoire)'), 'doublon')
  await u.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ reason: 'doublon' }))
})
test('received and cancelled orders offer no workflow buttons', async () => {
  mockApi({ 'GET /api/achats/bc/14': { ...BC, statut: 'RECU' } })
  mount()
  await screen.findByRole('heading', { name: /BC-0014/ })
  for (const n of ['Envoyer au fournisseur', 'Annuler le bon de commande']) expect(screen.queryByRole('button', { name: n })).toBeNull()
})
test('PDF is fetched with the Authorization header', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T0K')
  const calls = mockApi({ 'GET /api/achats/bc/14': BC, 'GET /api/achats/bc/14/pdf': new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }) })
  const win = { location: { href: '' }, close: vi.fn(), document: { write: vi.fn() } }
  const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
  URL.createObjectURL = vi.fn(() => 'blob:bc')
  mount()
  await u.click(await screen.findByRole('button', { name: 'Télécharger le PDF' }))
  await waitFor(() => expect(open).toHaveBeenCalledWith('blob:bc', '_blank', 'noopener'))
  expect(calls.find((c) => c.path === '/api/achats/bc/14/pdf')!.url).not.toMatch(/token=/)
  open.mockRestore()
})
test('a missing order says so with a way back', async () => {
  mockApi({ 'GET /api/achats/bc/14': () => fail(404, 'BC non trouvé') })
  mount()
  expect(await screen.findByText('Bon de commande introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux bons de commande' })).toHaveAttribute('href', '/purchasing/orders')
})

test('a legacy CANCELLED order offers no workflow buttons', async () => {
  mockApi({ 'GET /api/achats/bc/14': { ...BC, statut: 'CANCELLED' } })
  mount()
  await screen.findByRole('heading', { name: /BC-0014/ })
  for (const n of ['Envoyer au fournisseur', 'Annuler le bon de commande']) expect(screen.queryByRole('button', { name: n })).toBeNull()
})
test('a draft can be e-mailed to the supplier, then is marked as sent', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/bc/14': { ...BC, fournisseur_email: 'achats@sahel.tn' }, 'POST /api/achats/bc/14/email': { ok: true }, 'PUT /api/achats/bc/14/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Envoyer par e-mail' }))
  expect(screen.getByLabelText('Adresse du destinataire')).toHaveValue('achats@sahel.tn')
  await u.click(screen.getByRole('button', { name: 'Envoyer et marquer envoyé' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ to: 'achats@sahel.tn' })
  expect(await screen.findByRole('status')).toHaveTextContent('achats@sahel.tn')
})

test('a double click on the cancellation sends it once', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/bc/14': { ...BC, statut: 'ENVOYE' }, 'PUT /api/achats/bc/14/cancel': () => new Promise(() => {}) })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler le bon de commande' }))
  await u.type(document.getElementById('bc-reason')!, 'doublon')
  const ok = screen.getByRole('button', { name: 'Confirmer l’annulation' })
  await u.click(ok)
  await waitFor(() => expect(ok).toBeDisabled())
  await u.click(ok)
  expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1)
})
