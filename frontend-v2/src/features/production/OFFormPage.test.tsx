import { ConfirmProvider } from '../../components/ConfirmProvider'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { MATERIAUX } from '../achats/bcFixtures'
import { OF_DETAIL } from './ofFixtures'
import { OFFormPage } from './OFFormPage'

const PRODUITS = [
  { id: 1, code: 'SOFEM-001', nom: 'Axe transmission', unite: 'pièce', prix_vente_ht: 125, famille: 'Arbres', bom: [{ materiau_id: 2, quantite_par_unite: 2 }, { materiau_id: 3, quantite_par_unite: 0.5 }] },
  { id: 2, code: 'SOFEM-002', nom: 'Bague configurable', unite: 'pièce', prix_vente_ht: 40, famille: 'Bagues', is_configurable: true, bom: [] },
]
const base = {
  'GET /api/produits': PRODUITS, 'GET /api/clients/choix': [{ id: 2, code: 'C-2', nom: 'Sotrapil' }, { id: 3, code: 'C-3', nom: 'Medis', alerte_paiement: true, alerte_paiement_motif: 'Impayés' }],
  'GET /api/materiaux': MATERIAUX, 'GET /api/machines': [{ id: 1, code: 'M1', nom: 'Tour CNC', atelier: 'Atelier A' }], 'GET /api/operateurs': [{ id: 1, nom: 'Trabelsi', prenom: 'Sami', role: 'OPERATEUR' }],
  'GET /api/operation-types': [{ id: 1, nom: 'Tournage' }], 'GET /api/of/chefs': [{ id: 5, nom: 'Chef', prenom: 'Karim' }],
  'GET /api/variants/product/1/config': { produit_id: 1, characteristics: [] },
  'GET /api/variants/product/2/config': { produit_id: 2, characteristics: [{ id: 10, code: 'COULEUR', label: 'Couleur', required: true, values: [{ id: 100, value: 'ROUGE', label: 'Rouge' }, { id: 101, value: 'BLEU', label: 'Bleu' }] }] },
}
const page = (route = '/production/work-orders/new') => renderWithProviders(<ConfirmProvider><Routes><Route path="/production/work-orders/new" element={<OFFormPage />} /><Route path="/production/work-orders/:id/edit" element={<OFFormPage />} /><Route path="/production/work-orders/:id" element={<div>detail-page</div>} /></Routes></ConfirmProvider>, route)
beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-28T09:00:00')) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
async function pickProduct(u: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await u.click(await screen.findByLabelText('Produit'))
  await u.click(await screen.findByRole('option', { name }))
}
// An order without a customer asks first.
async function createWithoutClient(u: ReturnType<typeof userEvent.setup>) {
  await u.click(screen.getByRole('button', { name: 'Créer l’ordre' }))
  await u.click(await screen.findByRole('button', { name: 'Créer sans client' }))
}
const qtyValues = () => screen.getAllByLabelText('Quantité requise').map((i) => (i as HTMLInputElement).value)

test('the due date defaults to two weeks out', async () => {
  mockApi(base)
  page()
  expect(await screen.findByLabelText('Échéance')).toHaveValue('12/12/2026')
})
test('picking a product fills the materials from its bill of materials, scaled by the quantity', async () => {
  const u = userEvent.setup()
  mockApi(base)
  page()
  await u.clear(await screen.findByLabelText('Quantité')); await u.type(screen.getByLabelText('Quantité'), '10')
  await pickProduct(u, /Axe/)
  await waitFor(() => expect(qtyValues()).toEqual(['20', '5']))
})
test('changing the quantity rescales untouched materials but keeps hand-edited ones', async () => {
  const u = userEvent.setup()
  mockApi(base)
  page()
  await pickProduct(u, /Axe/)
  await waitFor(() => expect(qtyValues()).toEqual(['2', '0,5']))
  const first = screen.getAllByLabelText('Quantité requise')[0]
  await u.clear(first); await u.type(first, '7')
  await u.clear(screen.getByLabelText('Quantité')); await u.type(screen.getByLabelText('Quantité'), '4')
  await waitFor(() => expect(qtyValues()).toEqual(['7', '2']))
})
test('creating posts the exact body (total material quantities) and opens the new order', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/of': { id: 21, numero: 'OF-2026-0021', das_crees: [] } })
  page()
  await pickProduct(u, /Axe/)
  await u.clear(screen.getByLabelText('Quantité')); await u.type(screen.getByLabelText('Quantité'), '10')
  await u.click(screen.getByLabelText('Client'))
  await u.click(await screen.findByRole('option', { name: /Sotrapil/ }))
  await u.click(screen.getByLabelText('Priorité'))
  await u.click(await screen.findByRole('option', { name: 'Urgente' }))
  await u.click(screen.getByLabelText('Chef de projet'))
  await u.click(await screen.findByRole('option', { name: /Karim/ }))
  await u.click(screen.getAllByLabelText('Opération')[0])
  await u.click(await screen.findByRole('option', { name: 'Tournage' }))
  await u.click(screen.getAllByLabelText('Machine')[0])
  await u.click(await screen.findByRole('option', { name: /Tour CNC/ }))
  await u.click(screen.getAllByLabelText('Opérateur')[0])
  await u.click(await screen.findByRole('option', { name: /Sami/ }))
  await u.click(screen.getByRole('button', { name: 'Créer l’ordre' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    produit_id: 1, quantite: 10, priorite: 'URGENT', client_id: 2, chef_projet_id: 5, date_echeance: '2026-12-12',
    operations: [{ operation_nom: 'Tournage', machine_id: 1, operateur_ids: [1] }],
    bom_overrides: [{ materiau_id: 2, quantite_requise: 20 }, { materiau_id: 3, quantite_requise: 5 }],
  })
  expect(await screen.findByText('detail-page')).toBeInTheDocument()
})
test('a product missing from the catalogue can be created from the order and is then selected', async () => {
  const u = userEvent.setup()
  let created = false
  const NEW = { id: 99, code: 'SOFEM-099', nom: 'Arbre diamètre 50', unite: 'pièce', prix_vente_ht: 80, bom: [] }
  const calls = mockApi({
    ...base,
    'GET /api/produits': () => (created ? [...PRODUITS, NEW] : PRODUITS),
    'GET /api/variants/product/99/config': { produit_id: 99, characteristics: [] },
    'POST /api/produits': () => { created = true; return { id: 99, code: 'SOFEM-099' } },
    'POST /api/of': { id: 22, numero: 'OF-2026-0022', das_crees: [] },
  })
  page()
  await u.click(await screen.findByLabelText('Produit'))
  await u.keyboard('Arbre diamètre 50')
  await u.click(await screen.findByRole('option', { name: /Créer « Arbre diamètre 50 »/ }))
  const dlg = within(await screen.findByRole('dialog', { name: 'Nouveau produit' }))
  expect(dlg.getByLabelText('Désignation')).toHaveValue('Arbre diamètre 50')
  expect(dlg.queryByRole('button', { name: 'Plus tard' })).toBeNull()
  await u.type(dlg.getByLabelText('Unité'), 'pièce')
  await u.click(await screen.findByRole('option', { name: 'pièce' }))
  await u.type(dlg.getByLabelText('Prix de vente HT'), '80')
  await u.click(dlg.getByRole('button', { name: 'Créer le produit' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByLabelText('Produit')).toHaveValue('Arbre diamètre 50')
  await createWithoutClient(u)
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/of')).toBe(true))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/of')!.body).toMatchObject({ produit_id: 99, quantite: 1 })
})
test('a material missing from stock can be created from the order and fills the row', async () => {
  const u = userEvent.setup()
  let created = false
  const calls = mockApi({
    ...base,
    'GET /api/materiaux': () => (created ? [...MATERIAUX, { id: 77, code: 'MAT-077', nom: 'Thyrite', unite: 'kg', stock_actuel: 0 }] : MATERIAUX),
    'POST /api/materiaux': () => { created = true; return { id: 77, code: 'MAT-077' } },
    'POST /api/of': { id: 23, numero: 'OF-2026-0023', das_crees: [] },
  })
  page()
  await pickProduct(u, /Axe/)
  await u.click(screen.getByRole('button', { name: 'Ajouter une matière' }))
  const cells = await screen.findAllByLabelText('Matière')
  await u.click(cells[cells.length - 1])
  await u.keyboard('Thyrite')
  await u.click(await screen.findByRole('option', { name: /Créer « Thyrite »/ }))
  const dlg = within(await screen.findByRole('dialog', { name: 'Nouvel article' }))
  expect(dlg.getByLabelText('Désignation')).toHaveValue('Thyrite')
  await u.type(dlg.getByLabelText('Unité'), 'kg')
  await u.click(await screen.findByRole('option', { name: 'kg' }))
  await u.click(dlg.getByRole('button', { name: 'Créer l\'article' }))
  expect(await screen.findByText(/Article « Thyrite » créé/)).toBeInTheDocument()
  const q = screen.getAllByLabelText('Quantité requise'); await u.type(q[q.length - 1], '3')
  await createWithoutClient(u)
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/of')).toBe(true))
  expect((calls.find((c) => c.method === 'POST' && c.path === '/api/of')!.body as { bom_overrides: unknown[] }).bom_overrides).toContainEqual({ materiau_id: 77, quantite_requise: 3 })
})
test('a product and a quantity of at least 1 are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  page()
  await screen.findByLabelText('Produit')
  await u.click(screen.getByRole('button', { name: 'Créer l’ordre' }))
  expect(await screen.findByText('Choisissez un produit.')).toBeInTheDocument()
  await pickProduct(u, /Axe/)
  await u.clear(screen.getByLabelText('Quantité')); await u.type(screen.getByLabelText('Quantité'), '0')
  await u.click(screen.getByRole('button', { name: 'Créer l’ordre' }))
  expect(await screen.findByText('La quantité doit être au moins 1.')).toBeInTheDocument()
  // a decimal or exponent quantity is refused with a message, never rounded in silence (2,5 → 3, 1e3 → 1)
  for (const v of ['2,5', '1e3']) {
    await u.clear(screen.getByLabelText('Quantité')); await u.type(screen.getByLabelText('Quantité'), v)
    await u.click(screen.getByRole('button', { name: 'Créer l’ordre' }))
    expect(await screen.findByText('La quantité doit être un nombre entier de pièces (ex. 3).')).toBeInTheDocument()
  }
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('an order without a customer can be given up at the question', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  page()
  await pickProduct(u, /Axe/)
  await u.click(screen.getByRole('button', { name: 'Créer l’ordre' }))
  await u.click(await screen.findByRole('button', { name: 'Annuler' }))
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('a customer with a payment alert shows the reason', async () => {
  const u = userEvent.setup()
  mockApi(base)
  page()
  await u.click(await screen.findByLabelText('Client'))
  await u.click(await screen.findByRole('option', { name: /Medis/ }))
  expect(await screen.findByText('Alerte paiement sur ce client : Impayés')).toBeInTheDocument()
})
test('a configurable product asks for its options and sends the selections', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/of': { id: 22, numero: 'OF-22' } })
  page()
  await pickProduct(u, /Bague/)
  await u.click(await screen.findByRole('button', { name: 'Créer l’ordre' }))
  expect(await screen.findByText('Choisissez une valeur pour : COULEUR.')).toBeInTheDocument()
  await u.click(screen.getByLabelText('Couleur'))
  await u.click(await screen.findByRole('option', { name: 'Bleu' }))
  await createWithoutClient(u)
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body.selections).toEqual({ COULEUR: 'BLEU' })
})
test('a server error is shown and nothing navigates', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/of': () => fail(400, 'Produit non trouvé') })
  page()
  await pickProduct(u, /Axe/)
  await createWithoutClient(u)
  expect(await screen.findByText('Produit non trouvé')).toBeInTheDocument()
  expect(screen.queryByText('detail-page')).toBeNull()
})
test('editing loads the order and saves through the full update with per-unit material quantities', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/of/7': OF_DETAIL, 'GET /api/of/7/operations': [{ id: 1, operation_nom: 'Tournage', machine_id: 1, operateurs: [{ id: 1 }], ordre: 1 }], 'PUT /api/of/7/full': { message: 'ok' } })
  page('/production/work-orders/7/edit')
  expect(await screen.findByDisplayValue('Livrer vite')).toBeInTheDocument()
  expect(screen.getByLabelText('Quantité')).toHaveValue('10')
  await waitFor(() => expect(qtyValues()).toEqual(['20', '5']))
  await u.click(screen.getByRole('button', { name: 'Enregistrer les modifications' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  const b = calls.find((c) => c.method === 'PUT')!.body
  expect(b).toMatchObject({ produit_id: 1, quantite: 10, priorite: 'URGENT', client_id: 2, date_echeance: '2026-12-20', atelier: 'Atelier A', notes: 'Livrer vite' })
  expect(b.bom_overrides).toEqual([{ materiau_id: 2, quantite_requise: 2 }, { materiau_id: 3, quantite_requise: 0.5 }])
  expect(b.operations).toEqual([{ operation_nom: 'Tournage', machine_id: 1, operateur_ids: [1], ordre: 1 }])
})
test('editing keeps every operator of an operation, and one can be removed', async () => {
  const u = userEvent.setup()
  const ops = [{ id: 1, operation_nom: 'Tournage', machine_id: 1, operateurs: [{ id: 1, prenom: 'Sami', nom: 'Trabelsi' }, { id: 9, prenom: 'Ali', nom: 'Ben' }, { id: 10, prenom: 'Mona', nom: 'Said' }], ordre: 1 }]
  const calls = mockApi({ ...base, 'GET /api/of/7': OF_DETAIL, 'GET /api/of/7/operations': ops, 'PUT /api/of/7/full': { message: 'ok' } })
  page('/production/work-orders/7/edit')
  await u.click(await screen.findByRole('button', { name: 'Retirer Mona Said' }))
  await u.click(screen.getByRole('button', { name: /Enregistrer/ }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect((calls.find((c) => c.method === 'PUT')!.body as { operations: { operateur_ids: number[] }[] }).operations[0].operateur_ids).toEqual([1, 9])
})
test('a completed order cannot be edited', async () => {
  mockApi({ ...base, 'GET /api/of/7': { ...OF_DETAIL, statut: 'COMPLETED' }, 'GET /api/of/7/operations': [] })
  page('/production/work-orders/7/edit')
  expect(await screen.findByText('Un ordre terminé ou annulé ne peut plus être modifié.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enregistrer les modifications' })).toBeNull()
})
test('403 on the product list explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/produits': () => fail(403, 'Accès refusé') })
  page()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
void within

test('the full edit carries the version the form was opened with, and a conflict is shown', async () => {
  const u = userEvent.setup()
  const conflict = new Response(JSON.stringify({ ok: false, code: 'HTTP_409', error: { code: 'VERSION_CONFLICT', error: 'Ce document a été modifié par quelqu\u2019un d\u2019autre depuis que vous l\u2019avez ouvert' } }),
    { status: 409, headers: { 'content-type': 'application/json' } })
  const calls = mockApi({ ...base, 'GET /api/of/7': { ...OF_DETAIL, version: 6 }, 'GET /api/of/7/operations': [{ id: 1, operation_nom: 'Tournage', machine_id: 1, operateurs: [{ id: 1 }], ordre: 1 }], 'PUT /api/of/7/full': conflict })
  page('/production/work-orders/7/edit')
  expect(await screen.findByDisplayValue('Livrer vite')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Enregistrer les modifications' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.headers['If-Match']).toBe('"6"')
  expect(await screen.findByText(/modifié par quelqu\u2019un d\u2019autre/)).toBeInTheDocument()
  expect(screen.queryByText('detail-page')).toBeNull()                                  // not saved, not left
})
test('a repeat product can take over the operations of its last work order', async () => {
  const u = userEvent.setup()
  mockApi({ ...base,
    'GET /api/of': [{ id: 30, numero: 'OF-2026-0030', produit_id: 1, statut: 'COMPLETED', operations: [{ id: 1 }] }],
    'GET /api/of/30/operations': [{ operation_nom: 'Tournage', machine_id: 1, operateurs: [{ id: 1 }] }],
  })
  page()
  await pickProduct(u, /Axe/)
  await u.click(await screen.findByRole('button', { name: 'Reprendre les opérations de OF-2026-0030' }))
  await waitFor(() => expect((screen.getAllByLabelText('Opération')[0] as HTMLInputElement).value || screen.getAllByLabelText('Opération')[0].textContent).toContain('Tournage'))
})
