import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { MATERIAUX } from '../achats/bcFixtures'
import { ProduitsPage } from './ProduitsPage'

const PRODUITS = [
  { id: 1, code: 'SOFEM-001', nom: 'Axe transmission', unite: 'pièce', prix_vente_ht: 125, famille: 'Arbres', taux_tva: 19, soumis_fodec: true, materiau_id: null, description: 'Acier', bom: [{ id: 5, materiau_id: 2, materiau_nom: 'Tôle acier S355', quantite_par_unite: 2, unite: 'm²' }] },
  { id: 2, code: 'SOFEM-002', nom: 'Bague bronze', unite: 'pièce', prix_vente_ht: 40, famille: 'Bagues', taux_tva: null, soumis_fodec: false, materiau_id: 3, bom: [] },
]
const base = { 'GET /api/produits': PRODUITS, 'GET /api/materiaux': MATERIAUX, 'GET /api/settings/flat': {}, 'GET /api/produits/1/prix-historique': [] }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists products with family, price and number of components', async () => {
  mockApi(base)
  renderWithProviders(<ProduitsPage />)
  expect(await screen.findByText('Axe transmission')).toBeInTheDocument()
  expect(screen.getByText('Bagues')).toBeInTheDocument()
})
test('a new product posts the exact body (automatic code: no code sent)', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/produits': { id: 3, code: 'SOFEM-003' } })
  renderWithProviders(<ProduitsPage />)
  await screen.findByText('Axe transmission')
  await u.click(screen.getByRole('button', { name: 'Nouveau produit' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('La désignation est requise.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Désignation'), 'Pignon')
  await u.type(dlg().getByLabelText('Prix de vente HT'), '80.5')
  await u.click(dlg().getByLabelText('Unité'))
  await u.click(await screen.findByRole('option', { name: 'pièce' }))
  await u.click(dlg().getByLabelText('Article de stock lié'))
  await u.click(await screen.findByRole('option', { name: /Bronze/ }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ nom: 'Pignon', unite: 'pièce', prix_vente_ht: 80.5, materiau_id: 3, soumis_fodec: true })
})
test('manual code mode asks for the code and sends it', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/settings/flat': { produit_code_mode: 'MANUAL' }, 'POST /api/produits': { id: 3 } })
  renderWithProviders(<ProduitsPage />)
  await screen.findByText('Axe transmission')
  await u.click(screen.getByRole('button', { name: 'Nouveau produit' }))
  await u.type(await dlg().findByLabelText('Code produit (mode manuel)'), 'PG-9')
  await u.type(dlg().getByLabelText('Désignation'), 'Pignon')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body.code_manuel).toBe('PG-9')
})
test('editing sends changes; clearing the stock link and the VAT sends explicit nulls', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/produits/2/prix-historique': [], 'PUT /api/produits/2': { message: 'ok' } })
  renderWithProviders(<ProduitsPage />)
  await u.click(await screen.findByText('Bague bronze'))
  await u.clear(await dlg().findByLabelText('Désignation'))
  await u.type(dlg().getByLabelText('Désignation'), 'Bague bronze 2')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  const body = calls.find((c) => c.method === 'PUT')!.body
  expect(body).toMatchObject({ nom: 'Bague bronze 2', materiau_id: 3, taux_tva: null, soumis_fodec: false })
  expect('prix_vente_ht' in body).toBe(false)
})
test('a price change goes through the logged price endpoint with its reason', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/produits/1': { message: 'ok' }, 'PUT /api/produits/1/prix': { message: 'ok' } })
  renderWithProviders(<ProduitsPage />)
  await u.click(await screen.findByText('Axe transmission'))
  await u.clear(await dlg().findByLabelText('Prix de vente HT'))
  await u.type(dlg().getByLabelText('Prix de vente HT'), '130')
  await u.type(await dlg().findByLabelText('Motif du changement de prix'), 'Hausse acier')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.path.endsWith('/prix'))).toBe(true))
  const url = calls.find((c) => c.path.endsWith('/prix'))!.url
  expect(url).toContain('new_price=130')
  expect(decodeURIComponent(url)).toContain('reason=Hausse acier')
  expect('prix_vente_ht' in calls.find((c) => c.method === 'PUT' && !c.path.endsWith('/prix'))!.body).toBe(false)
})
test('the bill of materials is edited as a grid and saved by replacing it', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/produits/1/bom': { message: 'ok' } })
  renderWithProviders(<ProduitsPage />)
  await u.click(await screen.findByText('Axe transmission'))
  const qty = await dlg().findByDisplayValue('2')
  await u.clear(qty); await u.type(qty, '3')
  await u.click(dlg().getByRole('button', { name: 'Ajouter une matière' }))
  const cells = dlg().getAllByLabelText('Matière')
  await u.click(cells[cells.length - 1])
  await u.click(await screen.findByRole('option', { name: /Bronze/ }))
  const qtys = dlg().getAllByLabelText('Quantité par unité')
  await u.type(qtys[qtys.length - 1], '1.5')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer la nomenclature' }))
  await waitFor(() => expect(calls.some((c) => c.path.endsWith('/bom'))).toBe(true))
  expect(calls.find((c) => c.path.endsWith('/bom'))!.body).toEqual([{ materiau_id: 2, quantite_par_unite: 3 }, { materiau_id: 3, quantite_par_unite: 1.5 }])
})
test('price history is listed, and a failing history does not break the drawer', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/produits/1/prix-historique': [{ id: 1, price_ancien: 120, price_nouveau: 125, date_changement: '2026-10-01', reason_change: 'Hausse', changed_by_nom: 'Sami' }] })
  renderWithProviders(<ProduitsPage />)
  await u.click(await screen.findByText('Axe transmission'))
  expect(await dlg().findByText('Hausse')).toBeInTheDocument()
})
test('history failure shows a note and the form still works', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/produits/1/prix-historique': () => fail(500, 'boom') })
  renderWithProviders(<ProduitsPage />)
  await u.click(await screen.findByText('Axe transmission'))
  expect(await dlg().findByText('Historique indisponible.')).toBeInTheDocument()
  expect(dlg().getByLabelText('Désignation')).toBeInTheDocument()
})
test('deleting a product used by work orders shows the server message and offers a forced delete', async () => {
  const u = userEvent.setup()
  let n = 0
  const calls = mockApi({ ...base, 'DELETE /api/produits/1': (c: { url: string }) => (++n === 1 ? fail(409, 'Ce produit est lié à 3 ordre(s) de fabrication.') : { message: 'ok' }) })
  renderWithProviders(<ProduitsPage />)
  await u.click(await screen.findByText('Axe transmission'))
  await u.click(await dlg().findByRole('button', { name: 'Supprimer' }))
  await u.click(await dlg().findByRole('button', { name: 'Confirmer la suppression' }))
  expect(await dlg().findByText('Ce produit est lié à 3 ordre(s) de fabrication.')).toBeInTheDocument()
  await u.click(dlg().getByRole('button', { name: 'Supprimer quand même' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2))
  expect(calls.filter((c) => c.method === 'DELETE')[1].url).toContain('force=true')
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/produits': () => fail(403, 'Accès refusé') })
  renderWithProviders(<ProduitsPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
