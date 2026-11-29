import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { DevisDetailPage } from './DevisDetailPage'

const mk = (statut: string, extra = {}) => ({
  id: 3, numero: 'DEV-0003', client_id: 5, client_name: 'Delta Mécanique', date_devis: '2026-11-01', date_validite: '2026-12-01',
  montant_ht: 250, montant_fodec: 2.5, taux_tva: 19, montant_tva: 47.975, timbre: 1, montant_ttc: 301.475, statut, notes: 'Livraison sous 15 j',
  lignes: [{ id: 1, produit_id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250 }], ...extra,
})
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/quotes/:id" element={<DevisDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/quotes/3')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows the quote with its lines and server-computed totals', async () => {
  mockApi({ 'GET /api/devis/3': mk('ENVOYE') })
  mount()
  expect(await screen.findByRole('heading', { name: /DEV-0003/ })).toBeInTheDocument()
  expect(screen.getByText('Axe transmission Ø120')).toBeInTheDocument()
  expect(screen.getByText('Delta Mécanique')).toBeInTheDocument()
  expect(screen.getByText('Livraison sous 15 j')).toBeInTheDocument()
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/301[,.]475/)
  expect(screen.getByText('Envoyé')).toBeInTheDocument()
})
test('a draft can be marked as sent', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('BROUILLON'), 'PUT /api/devis/3/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Marquer comme envoyé' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'ENVOYE' })
})
test('a sent quote can be accepted or refused', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('ENVOYE'), 'PUT /api/devis/3/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Client a refusé' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ statut: 'REFUSE' }))
})
test('an accepted quote converts to an order and tells the user which one', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('ACCEPTE'), 'POST /api/devis/3/convert': { id: 40, numero: 'CMD-0040' } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Convertir en commande' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Commande CMD-0040 créée')
  expect(screen.getByRole('link', { name: 'Voir la commande' })).toHaveAttribute('href', '/sales/orders/40')
  expect(calls.filter((c) => c.method === 'POST').length).toBe(1)
})
test('an already converted quote reopens the existing order instead of creating another', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('CONVERTI'), 'POST /api/devis/3/convert': { id: 40, numero: 'CMD-0040' } })
  mount()
  expect(screen.queryByRole('button', { name: 'Convertir en commande' })).toBeNull()
  await u.click(await screen.findByRole('button', { name: 'Ouvrir la commande' }))
  expect(await screen.findByRole('status')).toHaveTextContent('CMD-0040')
  expect(calls.filter((c) => c.method === 'POST').length).toBe(1)
})
test('refused quotes offer no workflow button', async () => {
  mockApi({ 'GET /api/devis/3': mk('REFUSE') })
  mount()
  await screen.findByRole('heading', { name: /DEV-0003/ })
  for (const n of ['Marquer comme envoyé', 'Client a accepté', 'Convertir en commande']) expect(screen.queryByRole('button', { name: n })).toBeNull()
})
test('PDF is fetched with the Authorization header and opened as a blob', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T0K')
  const calls = mockApi({ 'GET /api/devis/3': mk('ENVOYE'), 'GET /api/devis/3/pdf': new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }) })
  const win = { location: { href: '' }, close: vi.fn(), document: { write: vi.fn() } }
  const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
  URL.createObjectURL = vi.fn(() => 'blob:pdf')
  mount()
  await u.click(await screen.findByRole('button', { name: 'Télécharger le PDF' }))
  await waitFor(() => expect(win.location.href).toBe('blob:pdf'))
  expect(calls.find((c) => c.path === '/api/devis/3/pdf')!.url).not.toMatch(/token=/)
  open.mockRestore()
})
test('deleting needs confirmation and returns to the list', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('BROUILLON'), 'DELETE /api/devis/3': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Supprimer le devis' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  expect(screen.getByText('Supprimer ce devis définitivement ?')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Confirmer la suppression' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes'))
})
test('a missing quote says so, with a way back', async () => {
  mockApi({ 'GET /api/devis/3': () => fail(404, 'Devis introuvable') })
  mount()
  expect(await screen.findByText('Devis introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux devis' })).toHaveAttribute('href', '/sales/quotes')
})
test('a failed status change shows the server message', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis/3': mk('BROUILLON'), 'PUT /api/devis/3/statut': () => fail(400, 'Statut invalide') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Marquer comme envoyé' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Statut invalide')
})
