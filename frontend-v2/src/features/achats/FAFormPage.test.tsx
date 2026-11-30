import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { addDays, isoToday } from '../../lib/dates'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FAFormPage } from './FAFormPage'
import { isoToDisplay } from '../../components/DateInput'

const A_FACTURER = {
  brs: [
    { id: 30, numero: 'BR-0030', date_reception: '2026-11-25', statut: 'COMPLET', bc_numero: 'BC-0014', fournisseur_id: 3, fournisseur_nom: 'Aciers du Sahel', montant_ht: 1000 },
    { id: 31, numero: 'BR-0031', date_reception: '2026-11-26', statut: 'COMPLET', bc_numero: 'BC-0015', fournisseur_id: 3, fournisseur_nom: 'Aciers du Sahel', montant_ht: 500 },
    { id: 32, numero: 'BR-0032', date_reception: '2026-11-26', statut: 'COMPLET', bc_numero: 'BC-0016', fournisseur_id: 4, fournisseur_nom: 'Bronze Import', montant_ht: 200 },
  ],
  litiges: [{ id: 40, numero: 'BR-0040', litige_motif: 'prix', fournisseur_id: 3 }],
}
const FOURN = [{ id: 3, nom: 'Aciers du Sahel', delai_paiement_jours: 60, tva_defaut: 13 }, { id: 4, nom: 'Bronze Import' }]
const base = (extra = {}) => ({ 'GET /api/fournisseurs': FOURN, 'GET /api/settings/flat': { tva_rate: '19', timbre_montant: '1', delai_paiement_jours: '30' }, 'GET /api/achats/br-a-facturer': A_FACTURER, ...extra })
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/purchasing/invoices/new" element={<FAFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/purchasing/invoices/new')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
async function pickSupplier(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(screen.getByLabelText('Fournisseur avec des BR à facturer'))
  await u.click(await screen.findByRole('option', { name: new RegExp(name) }))
}

test('only suppliers with confirmed receipts are offered, with their count', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await u.click(await screen.findByLabelText('Fournisseur avec des BR à facturer'))
  expect(await screen.findByRole('option', { name: /Aciers du Sahel/ })).toHaveTextContent('2')
  expect(screen.getByRole('option', { name: /Bronze Import/ })).toHaveTextContent('1')
})
test('choosing a supplier ticks its receipts, derives the due date from its terms and the VAT from its default', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await pickSupplier(u, 'Aciers')
  expect(await screen.findByRole('checkbox', { name: /BR-0030/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /BR-0031/ })).toBeChecked()
  expect(screen.queryByRole('checkbox', { name: /BR-0032/ })).toBeNull()
  await waitFor(() => expect(screen.getByLabelText('Échéance')).toHaveValue(isoToDisplay(addDays(isoToday(), 60))))
  expect(screen.getByLabelText('Taux de TVA (%)')).toHaveValue('13')
  // 1500 HT + 13 % + 1 stamp = 1696
  expect(screen.getByTestId('estimate-ttc').textContent).toMatch(/1\D?696[,.]000/)
})
test('unticking a receipt refreshes the estimate; disputed receipts are listed as not invoiceable', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await pickSupplier(u, 'Aciers')
  await u.click(await screen.findByRole('checkbox', { name: /BR-0031/ }))
  await waitFor(() => expect(screen.getByTestId('estimate-ttc').textContent).toMatch(/1\D?131[,.]000/))
  expect(screen.getByText(/Contestés \(non facturables\) : BR-0040/)).toBeInTheDocument()
})
test('the gap with the paper invoice is shown as you type', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await pickSupplier(u, 'Aciers')
  await screen.findByRole('checkbox', { name: /BR-0030/ })
  await u.type(screen.getByLabelText('Montant TTC de la facture papier'), '1700')
  expect(await screen.findByText(/Écart avec la facture papier/)).toHaveTextContent(/4[,.]000/)
  await u.clear(screen.getByLabelText('Montant TTC de la facture papier'))
  await u.type(screen.getByLabelText('Montant TTC de la facture papier'), '1696')
  expect(await screen.findByText('Le montant correspond à la facture papier.')).toBeInTheDocument()
})
test('creates the invoice with the exact body and opens it', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base({ 'POST /api/achats/fa/from-brs': { id: 60, numero: 'FA-0060', ecart_papier: null } }))
  mount()
  await pickSupplier(u, 'Aciers')
  await screen.findByRole('checkbox', { name: /BR-0030/ })
  await u.type(screen.getByLabelText('N° facture fournisseur'), 'F-889')
  await u.type(screen.getByLabelText('Montant TTC de la facture papier'), '1696')
  await u.click(screen.getByRole('button', { name: 'Créer la facture d’achat' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/purchasing/invoices/60'))
  expect(calls.find((c) => c.path === '/api/achats/fa/from-brs')!.body).toEqual({
    br_ids: [30, 31], numero_fournisseur: 'F-889', date_facture: isoToday(), date_echeance: addDays(isoToday(), 60), montant_papier: 1696, taux_tva: 13, notes: null,
  })
})
test('a supplier and at least one receipt are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base())
  mount()
  await u.click(await screen.findByRole('button', { name: 'Créer la facture d’achat' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez un fournisseur.')
  await pickSupplier(u, 'Aciers')
  await u.click(await screen.findByRole('checkbox', { name: /BR-0030/ }))
  await u.click(screen.getByRole('checkbox', { name: /BR-0031/ }))
  await u.click(screen.getByRole('button', { name: 'Créer la facture d’achat' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez au moins un BR.')
  expect(calls.some((c) => c.path === '/api/achats/fa/from-brs')).toBe(false)
})
test('a due date before the invoice date is refused locally', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base())
  mount()
  await pickSupplier(u, 'Aciers')
  await screen.findByRole('checkbox', { name: /BR-0030/ })
  const due = screen.getByLabelText('Échéance')
  await u.clear(due)
  await u.type(due, '2001-01-01')
  await u.click(screen.getByRole('button', { name: 'Créer la facture d’achat' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('L’échéance est avant la date de facture.')
  expect(calls.some((c) => c.path === '/api/achats/fa/from-brs')).toBe(false)
})
test('the server message is shown when creation fails', async () => {
  const u = userEvent.setup()
  mockApi(base({ 'POST /api/achats/fa/from-brs': () => fail(409, 'BR non facturable(s) — BR-0030: déjà facturé') }))
  mount()
  await pickSupplier(u, 'Aciers')
  await screen.findByRole('checkbox', { name: /BR-0030/ })
  await u.click(screen.getByRole('button', { name: 'Créer la facture d’achat' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('déjà facturé')
})

test('while the receipts are still loading the supplier list says "Chargement…", not "Aucun résultat"', async () => {
  const u = userEvent.setup()
  let release: (v: unknown) => void = () => {}
  mockApi(base({ 'GET /api/achats/br-a-facturer': () => new Promise((r) => { release = r }) }))
  mount()
  await u.click(await screen.findByLabelText('Fournisseur avec des BR à facturer'))
  expect(await screen.findByText('Chargement…')).toBeInTheDocument()
  expect(screen.queryByText('Aucun résultat')).toBeNull()
  release(A_FACTURER)
  expect(await screen.findByRole('option', { name: /Aciers du Sahel/ })).toBeInTheDocument()
})
test('receipts with no supplier are not offered as a supplier; the user is told why they cannot be invoiced', async () => {
  const u = userEvent.setup()
  const withLegacy = { ...A_FACTURER, brs: [...A_FACTURER.brs, { id: 90, numero: 'BR-0090', statut: 'COMPLET', bc_numero: 'BC-0001', fournisseur_id: null, fournisseur_nom: 'A DEFINIR', montant_ht: 100 }, { id: 91, numero: 'BR-0091', statut: 'COMPLET', bc_numero: 'BC-0002', fournisseur_id: null, fournisseur_nom: 'A DEFINIR', montant_ht: 50 }] }
  mockApi(base({ 'GET /api/achats/br-a-facturer': withLegacy }))
  mount()
  await u.click(await screen.findByLabelText('Fournisseur avec des BR à facturer'))
  await screen.findByRole('option', { name: /Aciers du Sahel/ })
  expect(screen.queryByRole('option', { name: /A DEFINIR/ })).toBeNull()
  expect(screen.getByText('2 réceptions sans fournisseur ne peuvent pas être facturées ici : renseignez le fournisseur sur leur bon de commande.')).toBeInTheDocument()
})
