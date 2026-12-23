import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { BR_LIST } from './brFixtures'
import { BRDetailPage } from './BRDetailPage'

const mount = (id = 30) => renderWithProviders(<Routes><Route path="/purchasing/receipts/:id" element={<BRDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes>, `/purchasing/receipts/${id}`)
beforeEach(() => { localStorage.clear(); vi.spyOn(window, 'confirm').mockReturnValue(true) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const row = (i: number) => screen.getAllByRole('row')[i]

test('a pending receipt shows its lines prefilled: quantity = ordered, price = average cost (auto)', async () => {
  mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30) })
  mount()
  expect(await screen.findByRole('heading', { name: /BR-0030/ })).toBeInTheDocument()
  expect(within(row(1)).getByLabelText('Quantité reçue')).toHaveValue('20')
  expect(within(row(1)).getByLabelText('Prix unitaire')).toHaveValue('96')
  expect(within(row(1)).getByLabelText('Prix unitaire').closest('td')).toHaveAttribute('data-auto', 'true')
  expect(within(row(2)).getByLabelText('Prix unitaire')).toHaveValue('')
})
test('confirming sends per-line quantities, prices, lots and expiries', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30), 'PUT /api/achats/br/30/confirmer': { ok: true } })
  mount()
  await screen.findByRole('heading', { name: /BR-0030/ })
  await u.type(within(row(1)).getByLabelText('Lot'), 'L-2026-11')
  await u.type(within(row(1)).getByLabelText('Expiration'), '2027-11-30')
  await u.type(within(row(2)).getByLabelText('Prix unitaire'), '38.5')
  await u.click(screen.getByRole('button', { name: 'Confirmer la réception' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Réception confirmée')
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
    quantite_recue: 0, prix_unitaire: 0, notes: null,
    lignes: [
      { br_ligne_id: 101, quantite_recue: 20, prix_unitaire: 96, lot_numero: 'L-2026-11', date_expiration: '2027-11-30' },
      { br_ligne_id: 102, quantite_recue: 4, prix_unitaire: 38.5 },
    ],
  })
})
test('receiving less than ordered announces the remainder receipt', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30), 'PUT /api/achats/br/30/confirmer': { ok: true } })
  mount()
  await screen.findByRole('heading', { name: /BR-0030/ })
  const q = within(row(1)).getByLabelText('Quantité reçue')
  await u.clear(q)
  await u.type(q, '12')
  await u.type(within(row(2)).getByLabelText('Prix unitaire'), '10')
  await u.click(screen.getByRole('button', { name: 'Confirmer la réception' }))
  expect(await screen.findByRole('status')).toHaveTextContent('un bon de réception pour le reste a été créé')
})
test('a line received with no price is refused and named', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30) })
  mount()
  await screen.findByRole('heading', { name: /BR-0030/ })
  await u.click(screen.getByRole('button', { name: 'Confirmer la réception' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Saisissez le prix unitaire de « Visserie »')
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
})
test('at least one quantity is required and a bad expiry date is refused', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30) })
  mount()
  await screen.findByRole('heading', { name: /BR-0030/ })
  await u.type(within(row(1)).getByLabelText('Expiration'), '31/02/2027')
  await u.click(screen.getByRole('button', { name: 'Confirmer la réception' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Date d’expiration invalide pour « Tôle acier S355 10 mm »')
  for (const i of [1, 2]) { const q = within(row(i)).getByLabelText('Quantité reçue'); await u.clear(q); await u.type(q, '0') }
  await u.clear(within(row(1)).getByLabelText('Expiration'))
  await u.click(screen.getByRole('button', { name: 'Confirmer la réception' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Saisissez une quantité reçue sur au moins une ligne.')
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
})
test('a server refusal is shown', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30), 'PUT /api/achats/br/30/confirmer': () => fail(409, 'BR deja poste au stock') })
  mount()
  await screen.findByRole('heading', { name: /BR-0030/ })
  await u.type(within(row(2)).getByLabelText('Prix unitaire'), '10')
  await u.click(screen.getByRole('button', { name: 'Confirmer la réception' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('deja poste')
})
test('a posted receipt is read-only', async () => {
  mockApi({ 'GET /api/achats/br/31': BR_LIST.find((b) => b.id === 31) })
  mount(31)
  expect(await screen.findByRole('heading', { name: /BR-0031/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Confirmer la réception' })).toBeNull()
  expect(screen.getByText('Stock mis à jour')).toBeInTheDocument()
})
test('a pending receipt can be cancelled only with a reason', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30), 'PUT /api/achats/br/30/cancel': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler le bon de réception' }))
  await u.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le motif d’annulation.')
  await u.type(screen.getByLabelText('Motif d’annulation (obligatoire)'), 'erreur')
  await u.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ reason: 'erreur' }))
})
test('an unknown receipt says so with a way back', async () => {
  mockApi({ 'GET /api/achats/br/99': () => fail(404, 'BR introuvable') })
  mount(99)
  expect(await screen.findByText('Bon de réception introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux bons de réception' })).toHaveAttribute('href', '/purchasing/receipts')
})
test('nothing is posted to stock until the quantities are confirmed', async () => {
  const u = userEvent.setup()
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const calls = mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30) })
  mount()
  await screen.findByRole('heading', { name: /BR-0030/ })
  await u.type(within(row(2)).getByLabelText('Prix unitaire'), '38.5')
  await u.click(screen.getByRole('button', { name: 'Confirmer la réception' }))
  expect(ask).toHaveBeenCalledWith(expect.stringContaining('définitive'))
  expect(calls.every((c) => c.method === 'GET')).toBe(true)
})

test('the screen reads only the receipt it shows, never the whole list', async () => {
  const calls = mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30) })
  mount()
  expect(await screen.findByRole('heading', { name: /BR-0030/ })).toBeInTheDocument()
  expect(calls.filter((c) => c.method === 'GET').map((c) => c.path)).toEqual(['/api/achats/br/30'])
})

test('a double click on the cancellation sends it once', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/achats/br/30': BR_LIST.find((b) => b.id === 30), 'PUT /api/achats/br/30/cancel': () => new Promise(() => {}) })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler le bon de réception' }))
  await u.type(document.getElementById('br-reason')!, 'doublon')
  const ok = screen.getByRole('button', { name: 'Confirmer l’annulation' })
  await u.click(ok)
  await waitFor(() => expect(ok).toBeDisabled())
  await u.click(ok)
  expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1)
})
