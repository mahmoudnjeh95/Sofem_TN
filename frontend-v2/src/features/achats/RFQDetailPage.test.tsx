import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { DP } from './rfqFixtures'
import { RFQDetailPage } from './RFQDetailPage'

const mount = () => renderWithProviders(<Routes><Route path="/purchasing/rfq/:id" element={<RFQDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes>, '/purchasing/rfq/5')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const row = (i: number) => screen.getAllByRole('row')[i]
const base = { 'GET /api/achats/demandes-prix/5': DP }

test('shows lines against suppliers with each price, the last price paid, and the cheapest highlighted', async () => {
  mockApi(base)
  mount()
  expect(await screen.findByRole('heading', { name: /DP-2026-005/ })).toBeInTheDocument()
  expect(within(row(1)).getByLabelText('Prix Aciers du Sahel')).toHaveValue('96')
  expect(within(row(1)).getByLabelText('Prix Bronze Import')).toHaveValue('92')
  expect(within(row(1)).getByLabelText('Prix Bronze Import').closest('td')).toHaveAttribute('data-best', 'true')
  expect(within(row(1)).getByLabelText('Prix Aciers du Sahel').closest('td')).not.toHaveAttribute('data-best')
  expect(within(row(1)).getByText(/94/)).toBeInTheDocument()
})
test('typing a lower price moves the highlight and updates the totals live', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByRole('heading', { name: /DP-2026-005/ })
  const p = within(row(1)).getByLabelText('Prix Aciers du Sahel')
  await u.clear(p)
  await u.type(p, '90')
  expect(p.closest('td')).toHaveAttribute('data-best', 'true')
  expect(within(row(1)).getByLabelText('Prix Bronze Import').closest('td')).not.toHaveAttribute('data-best')
  // supplier 3: 90*20 + 40*4 = 1960 ; best total: 90*20 + 40*4 = 1960
  expect(screen.getByTestId('total-3').textContent).toMatch(/1\D?960/)
  expect(screen.getByTestId('total-best').textContent).toMatch(/1\D?960/)
})
test('a supplier’s offer is saved with the exact body; a cleared price is sent as null', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/achats/demandes-prix/5/offres': DP })
  mount()
  await screen.findByRole('heading', { name: /DP-2026-005/ })
  await u.type(within(row(2)).getByLabelText('Prix Bronze Import'), '38.5')
  await u.clear(within(row(1)).getByLabelText('Délai Bronze Import'))
  await u.click(screen.getByRole('button', { name: 'Enregistrer l’offre de Bronze Import' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Offre de Bronze Import enregistrée')
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
    fournisseur_id: 4,
    offres: [{ ligne_id: 11, prix_unitaire: 92 }, { ligne_id: 12, prix_unitaire: 38.5 }, { ligne_id: 13, prix_unitaire: null }],
  })
})
test('ordering sends the retained supplier per line (cheapest by default) and lists the purchase orders created', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/achats/demandes-prix/5/commander': { ok: true, bcs: [{ id: 31, numero: 'BC-0031', fournisseur: 'Bronze Import', montant: 1840 }, { id: 32, numero: 'BC-0032', fournisseur: 'Aciers du Sahel', montant: 160 }], non_commandees: ['Peinture'] } })
  mount()
  await screen.findByRole('heading', { name: /DP-2026-005/ })
  await u.click(screen.getByRole('button', { name: 'Commander' }))
  expect(await screen.findByRole('link', { name: 'BC-0031' })).toHaveAttribute('href', '/purchasing/orders/31')
  expect(screen.getByText('Lignes sans offre, non commandées : Peinture')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ choix: [{ ligne_id: 11, fournisseur_id: 4 }, { ligne_id: 12, fournisseur_id: 3 }] })
})
test('the retained supplier can be overridden per line, and the expected delivery date is sent', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/achats/demandes-prix/5/commander': { ok: true, bcs: [], non_commandees: [] } })
  mount()
  await screen.findByRole('heading', { name: /DP-2026-005/ })
  await u.click(within(row(1)).getByLabelText('Fournisseur retenu'))
  await u.click(screen.getByRole('option', { name: 'Aciers du Sahel' }))
  await u.type(screen.getByLabelText('Livraison prévue'), '2026-12-20')
  await u.click(screen.getByRole('button', { name: 'Commander' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ choix: [{ ligne_id: 11, fournisseur_id: 3 }, { ligne_id: 12, fournisseur_id: 3 }], date_livraison_prevue: '2026-12-20' })
})
test('retaining a supplier that gave no price is refused before calling the server', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  mount()
  await screen.findByRole('heading', { name: /DP-2026-005/ })
  await u.click(within(row(2)).getByLabelText('Fournisseur retenu'))
  await u.click(screen.getByRole('option', { name: 'Bronze Import' }))
  await u.click(screen.getByRole('button', { name: 'Commander' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('« Visserie » : ce fournisseur n’a pas remis de prix.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('ordering with no offers at all is refused', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/achats/demandes-prix/5': { ...DP, lignes: DP.lignes.map((l) => ({ ...l, offres: {}, meilleur_fournisseur_id: null, meilleur_prix: null })) } })
  mount()
  await screen.findByRole('heading', { name: /DP-2026-005/ })
  await u.click(screen.getByRole('button', { name: 'Commander' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Aucune offre à commander.')
})
test('a request that is no longer open is read-only and lists its purchase orders', async () => {
  mockApi({ 'GET /api/achats/demandes-prix/5': { ...DP, statut: 'COMMANDEE', bcs: [{ id: 31, numero: 'BC-0031', fournisseur: 'Bronze Import', statut: 'DRAFT' }] } })
  mount()
  await screen.findByRole('heading', { name: /DP-2026-005/ })
  expect(screen.getByText('Cette demande n’est plus ouverte : les offres ne se modifient plus.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Commander' })).toBeNull()
  expect(screen.queryByLabelText('Prix Bronze Import')).toBeNull()
  expect(screen.getByRole('link', { name: 'BC-0031' })).toBeInTheDocument()
})
test('cancelling asks for confirmation', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/achats/demandes-prix/5/annuler': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler la demande' }))
  expect(calls.some((c) => c.path.endsWith('/annuler'))).toBe(false)
  await u.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.some((c) => c.path.endsWith('/annuler'))).toBe(true))
})
test('a server refusal when ordering is shown', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/achats/demandes-prix/5/commander': () => fail(409, 'Demande déjà commandée ou annulée') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Commander' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('déjà commandée')
})
test('a missing request says so with a way back', async () => {
  mockApi({ 'GET /api/achats/demandes-prix/5': () => fail(404, 'Demande de prix introuvable') })
  mount()
  expect(await screen.findByText('Demande de prix introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux demandes de prix' })).toHaveAttribute('href', '/purchasing/rfq')
})
