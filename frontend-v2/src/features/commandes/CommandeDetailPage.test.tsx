import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { CMD_DETAIL, CMD_RICH } from './commandesFixtures'
import { CommandeDetailPage } from './CommandeDetailPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/orders/:id" element={<CommandeDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/orders/40')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows lines, totals, quote link and the four status dimensions', async () => {
  mockApi({ 'GET /api/commandes-client/40': CMD_RICH })
  mount()
  expect(await screen.findByRole('heading', { name: /CMD-0040/ })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Lignes' })).getByText('Axe transmission Ø120')).toBeInTheDocument()
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/301[,.]475/)
  expect(screen.getByRole('link', { name: /DEV-0003/ })).toHaveAttribute('href', '/sales/quotes/3')
  expect(screen.getByText('Partiellement livrée')).toBeInTheDocument()
  expect(screen.getByText('Partiellement livré')).toBeInTheDocument()
  expect(screen.getByText('Partiellement facturé')).toBeInTheDocument()
  expect(screen.getByText('Partiellement payé')).toBeInTheDocument()
})
test('shows production orders, stock deliveries, payments and what is left to deliver', async () => {
  mockApi({ 'GET /api/commandes-client/40': CMD_RICH })
  mount()
  await screen.findByRole('heading', { name: /CMD-0040/ })
  expect(screen.getByText('OF-0007')).toBeInTheDocument()
  expect(screen.getByText('BL-0010')).toBeInTheDocument()
  expect(screen.getByText('ENC-0001')).toBeInTheDocument()
  const left = screen.getByRole('region', { name: 'Reste à livrer' })
  expect(left).toHaveTextContent('Axe transmission Ø120')
})
test('empty traceability sections are not shown', async () => {
  mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL })
  mount()
  await screen.findByRole('heading', { name: /CMD-0040/ })
  expect(screen.queryByRole('region', { name: 'Ordres de fabrication' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Encaissements' })).toBeNull()
})
test('production can be launched when no work order exists yet', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'POST /api/commandes-client/40/create-ofs': { created: ['OF-1', 'OF-2'], skipped: [], count: 2 } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Lancer la production' }))
  expect(await screen.findByRole('status')).toHaveTextContent('2 ordres de fabrication créés')
  expect(calls.filter((c) => c.method === 'POST').length).toBe(1)
})
test('lines skipped by the server (no catalogue item) are called out', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'POST /api/commandes-client/40/create-ofs': { created: ['OF-1'], skipped: ['Prestation sur plan'], count: 1 } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Lancer la production' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Prestation sur plan')
})
test('no launch button once work orders exist or when the order is cancelled', async () => {
  mockApi({ 'GET /api/commandes-client/40': CMD_RICH })
  const { unmount } = mount()
  await screen.findByRole('heading', { name: /CMD-0040/ })
  expect(screen.queryByRole('button', { name: 'Lancer la production' })).toBeNull()
  unmount()
  mockApi({ 'GET /api/commandes-client/40': { ...CMD_DETAIL, statut: 'ANNULEE', statut_global: 'ANNULEE' } })
  mount()
  await screen.findByRole('heading', { name: /CMD-0040/ })
  expect(screen.queryByRole('button', { name: 'Lancer la production' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Annuler la commande' })).toBeNull()
})
test('a server refusal to launch is shown', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'POST /api/commandes-client/40/create-ofs': () => fail(400, 'Des ordres de fabrication existent déjà pour cette commande') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Lancer la production' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('existent déjà')
})
test('cancelling needs confirmation and sends ANNULEE', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'PUT /api/commandes-client/40/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler la commande' }))
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  expect(screen.getByRole('button', { name: 'Confirmer l’annulation' })).toBeDisabled()
  await u.type(screen.getByLabelText('Motif de l’annulation'), 'Client a annulé le chantier')
  await u.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ statut: 'ANNULEE', reason: 'Client a annulé le chantier' }))
})
test('deleting needs confirmation and returns to the list', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'DELETE /api/commandes-client/40': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Supprimer la commande' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(screen.getByRole('button', { name: 'Confirmer la suppression' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/orders'))
})
test('a missing order says so with a way back', async () => {
  mockApi({ 'GET /api/commandes-client/40': () => fail(404, 'Commande introuvable') })
  mount()
  expect(await screen.findByText('Commande introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux commandes' })).toHaveAttribute('href', '/sales/orders')
})

test('a delivery note can be created from the order and opened', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'POST /api/bl/from-commande/40': { id: 77 } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Créer un BL' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/delivery/77'))
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
})
test('a cancelled order cannot create a delivery note', async () => {
  mockApi({ 'GET /api/commandes-client/40': { ...CMD_DETAIL, statut: 'ANNULEE', statut_global: 'ANNULEE' } })
  mount()
  await screen.findByRole('heading', { name: /CMD-0040/ })
  expect(screen.queryByRole('button', { name: 'Créer un BL' })).toBeNull()
})

test('a manager creates the new articles still pending on the order, then is pointed to their sheets', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'MANAGER')
  const calls = mockApi({
    'GET /api/commandes-client/40': { ...CMD_DETAIL, lignes: [{ id: 2, produit_id: null, designation: 'Palier FIN-7', quantite: 1, prix_unitaire_ht: 70, montant_ht: 70, nouveau_produit: true }] },
    'POST /api/commandes-client/40/produits': { produits_crees: [{ id: 12, code: 'SOFEM-012', nom: 'Palier FIN-7', ligne_id: 2, a_completer: true }], produits_en_attente: 0 },
  })
  mount()
  expect(await screen.findByTestId('pending-new-products')).toHaveTextContent('Palier FIN-7')
  expect(screen.getByText('produit à créer')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Créer les produits' }))
  expect(await screen.findByRole('link', { name: 'Compléter la fiche' })).toHaveAttribute('href', '/stock/products?edit=12')
  expect(calls.some((c) => c.method === 'POST' && c.path === '/api/commandes-client/40/produits')).toBe(true)
})
test('products to complete are linked from the order; Finance only sees what waits for a manager', async () => {
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'MANAGER')
  const lignes = [
    { id: 1, produit_id: 9, designation: 'Carter CX-9', quantite: 1, prix_unitaire_ht: 350, montant_ht: 350, nouveau_produit: true, produit_a_completer: true },
    { id: 2, produit_id: null, designation: 'Palier FIN-7', quantite: 1, prix_unitaire_ht: 70, montant_ht: 70, nouveau_produit: true },
  ]
  mockApi({ 'GET /api/commandes-client/40': { ...CMD_DETAIL, lignes } })
  const v = mount()
  const banner = await screen.findByTestId('products-to-complete')
  expect(within(banner).getByRole('link', { name: 'Carter CX-9' })).toHaveAttribute('href', '/stock/products?edit=9')
  v.unmount()
  localStorage.setItem('role', 'FINANCE')
  mockApi({ 'GET /api/commandes-client/40': { ...CMD_DETAIL, lignes } })
  mount()
  expect(await screen.findByTestId('pending-new-products')).toHaveTextContent('Un responsable (Manager / Admin) doit les créer')
  expect(screen.queryByRole('button', { name: 'Créer les produits' })).toBeNull()
  expect(screen.queryByTestId('products-to-complete')).toBeNull()
})

const PREVIEW = {
  lignes: [
    { designation: 'Axe — OF-0001', quantite: 2, prix_unitaire_ht: 100, montant_ht: 200, montant_ttc: 238, of_id: 1 },
    { designation: 'Usinage sur plan', quantite: 1, prix_unitaire_ht: 50, montant_ht: 50, montant_ttc: 59.5, commande_ligne_id: 3 },
  ],
  totaux: { montant_ht: 250, montant_fodec: 0, montant_tva: 47.5, timbre: 1, montant_ttc: 298.5 },
  en_production: ['OF-0002'], acomptes: [],
}
test('finance invoices the order in one invoice: preview, then create and open it', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'FINANCE')
  const calls = mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'GET /api/factures/commande/40/a-facturer': PREVIEW, 'POST /api/factures/from-commande/40': { id: 91 } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Facturer la commande' }))
  const panel = await screen.findByRole('region', { name: 'Facturer la commande' })
  expect(await within(panel).findByText('Usinage sur plan')).toBeInTheDocument()
  expect(within(panel).getByText('Axe — OF-0001')).toBeInTheDocument()
  expect(within(panel).getByText(/OF-0002/)).toBeInTheDocument()
  await u.click(within(panel).getByRole('button', { name: 'Créer la facture' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices/91'))
  expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/factures/from-commande/40')).toHaveLength(1)
})
test('nothing to invoice yet: no create button; sales users do not see the action', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'ADMIN')
  mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'GET /api/factures/commande/40/a-facturer': { lignes: [], en_production: ['OF-0002'], totaux: null, acomptes: [] } })
  const { unmount } = mount()
  await u.click(await screen.findByRole('button', { name: 'Facturer la commande' }))
  expect(await screen.findByText("Rien à facturer pour l'instant.")).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Créer la facture' })).toBeNull()
  unmount()
  localStorage.setItem('role', 'COMMERCIAL')
  mount()
  await screen.findByRole('heading', { name: /CMD-0040/ })
  expect(screen.queryByRole('button', { name: 'Facturer la commande' })).toBeNull()
})

test('cancelling cannot be confirmed twice, and a reason typed earlier is not kept', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'PUT /api/commandes-client/40/statut': () => new Promise(() => {}) })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler la commande' }))
  await u.type(screen.getByLabelText('Motif de l’annulation'), 'premier motif')
  await u.click(screen.getByRole('button', { name: 'Annuler' }))
  await u.click(screen.getByRole('button', { name: 'Annuler la commande' }))
  expect(screen.getByLabelText('Motif de l’annulation')).toHaveValue('')
  await u.type(screen.getByLabelText('Motif de l’annulation'), 'second motif')
  const ok = screen.getByRole('button', { name: 'Confirmer l’annulation' })
  await u.click(ok)
  await waitFor(() => expect(ok).toBeDisabled())
  expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1)
})
test('deleting an order cannot be confirmed twice', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'DELETE /api/commandes-client/40': () => new Promise(() => {}) })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Supprimer la commande' }))
  const ok = screen.getByRole('button', { name: 'Confirmer la suppression' })
  await u.click(ok)
  await waitFor(() => expect(ok).toBeDisabled())
  expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)
})
test('the customer’s own order number can be added later', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/commandes-client/40': CMD_DETAIL, 'PUT /api/commandes-client/40/reference-client': { reference_client: 'PO-9' } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Modifier le n° de commande du client' }))
  await u.type(screen.getByLabelText('N° de commande du client'), 'PO-9')
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ reference_client: 'PO-9' }))
})
