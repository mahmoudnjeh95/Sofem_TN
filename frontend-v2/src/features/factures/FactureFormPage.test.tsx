import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { addDays, isoToday } from '../../lib/dates'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FactureFormPage } from './FactureFormPage'
import { isoToDisplay } from '../../components/dateText'
import { previewPdf } from '../../lib/pdfViewer'

vi.mock('../../lib/pdfViewer', () => ({ previewPdf: vi.fn(async () => undefined) }))

const A_FACTURER = {
  clients: [{ client_id: 5, client_nom: 'Delta Mécanique', nb_bl: 2, montant_ttc: 400 }, { client_id: 6, client_nom: 'Tunisie Câbles', nb_bl: 1, montant_ttc: 90 }],
  bls: [
    { id: 10, numero: 'BL-0010', client_id: 5, client_nom: 'Delta Mécanique', date_livraison: '2026-11-20', montant_ht: 250, montant_ttc: 301.475, commande_numero: 'CMD-0040' },
    { id: 11, numero: 'BL-0011', client_id: 5, client_nom: 'Delta Mécanique', date_livraison: '2026-11-22', montant_ht: 80, montant_ttc: 98.525, commande_numero: null },
  ],
}
const CLIENTS = [{ id: 5, nom: 'Delta Mécanique', delai_paiement_jours: 45, actif: true }, { id: 6, nom: 'Tunisie Câbles', actif: true }]
const ESTIMATE = (ids: number[]) => ({ totaux: { montant_ht: ids.length * 100, montant_fodec: 1, montant_tva: 19, timbre: 1, montant_ttc: ids.length * 100 + 21 }, tva_recap: [{ taux_tva: 19, base: 101, montant_tva: 19 }], lignes: [], bls: [] })
const base = (extra = {}) => ({
  'GET /api/clients': CLIENTS, 'GET /api/settings/flat': { delai_paiement_jours: '30' },
  'GET /api/factures/bl-a-facturer': (c: { url: string }) => (c.url.includes('client_id=5') ? { clients: A_FACTURER.clients, bls: A_FACTURER.bls } : { clients: A_FACTURER.clients, bls: [] }),
  'POST /api/factures/estimate-bls': (c: { body: { bl_ids: number[] } }) => ESTIMATE(c.body.bl_ids),
  ...extra,
})
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/invoices/new" element={<FactureFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/invoices/new')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
async function pickClient(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(screen.getByLabelText('Client avec des BL à facturer'))
  await u.click(await screen.findByRole('option', { name: new RegExp(name) }))
}

test('only customers with delivered, un-invoiced notes are offered, with their count', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await u.click(await screen.findByLabelText('Client avec des BL à facturer'))
  expect(await screen.findByRole('option', { name: /Delta Mécanique/ })).toHaveTextContent('2')
})
test('choosing a customer selects all of its notes and shows the server preview', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await pickClient(u, 'Delta')
  expect(await screen.findByRole('checkbox', { name: /BL-0010/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /BL-0011/ })).toBeChecked()
  await waitFor(() => expect(screen.getByTestId('estimate-ttc').textContent).toMatch(/221[,.]000/))
})
test('unticking a note refreshes the preview', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await pickClient(u, 'Delta')
  await u.click(await screen.findByRole('checkbox', { name: /BL-0011/ }))
  await waitFor(() => expect(screen.getByTestId('estimate-ttc').textContent).toMatch(/121[,.]000/))
})
test('due date follows the customer terms (45 days), then the company default when none', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await pickClient(u, 'Delta')
  await waitFor(() => expect(screen.getByLabelText('Échéance')).toHaveValue(isoToDisplay(addDays(isoToday(), 45))))
  await u.click(screen.getByLabelText('Client avec des BL à facturer'))
  await u.click(await screen.findByRole('option', { name: /Tunisie/ }))
  await waitFor(() => expect(screen.getByLabelText('Échéance')).toHaveValue(isoToDisplay(addDays(isoToday(), 30))))
})
test('creates the invoice with the exact body and opens it', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base({ 'POST /api/factures/from-bls': { id: 30 } }))
  mount()
  await pickClient(u, 'Delta')
  await u.click(await screen.findByRole('checkbox', { name: /BL-0011/ }))
  await u.type(screen.getByLabelText('Notes'), 'Merci')
  await u.click(screen.getByRole('button', { name: 'Créer la facture' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices/30'))
  expect(calls.find((c) => c.path === '/api/factures/from-bls')!.body).toEqual({ bl_ids: [10], date_facture: isoToday(), date_echeance: addDays(isoToday(), 45), notes: 'Merci', acompte_ids: null })
})
test('a customer must be chosen and at least one note ticked', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base())
  mount()
  await u.click(await screen.findByRole('button', { name: 'Créer la facture' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez un client.')
  await pickClient(u, 'Delta')
  await u.click(await screen.findByRole('checkbox', { name: /BL-0010/ }))
  await u.click(screen.getByRole('checkbox', { name: /BL-0011/ }))
  await u.click(screen.getByRole('button', { name: 'Créer la facture' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez au moins un BL.')
  expect(calls.some((c) => c.path === '/api/factures/from-bls')).toBe(false)
})
test('a due date before the invoice date is refused before calling the server', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base())
  mount()
  await pickClient(u, 'Delta')
  await screen.findByRole('checkbox', { name: /BL-0010/ })
  const due = screen.getByLabelText('Échéance')
  await u.clear(due)
  await u.type(due, '2001-01-01')
  await u.click(screen.getByRole('button', { name: 'Créer la facture' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('L’échéance est avant la date de facture.')
  expect(calls.some((c) => c.path === '/api/factures/from-bls')).toBe(false)
})
test('the server message is shown when creation fails', async () => {
  const u = userEvent.setup()
  mockApi(base({ 'POST /api/factures/from-bls': () => fail(409, 'BL-0010 est déjà sur la facture FAC-0001') }))
  mount()
  await pickClient(u, 'Delta')
  await screen.findByRole('checkbox', { name: /BL-0010/ })
  await u.click(screen.getByRole('button', { name: 'Créer la facture' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('déjà sur la facture')
})
test('a customer with nothing to invoice says so', async () => {
  const u = userEvent.setup()
  mockApi(base())
  mount()
  await pickClient(u, 'Tunisie')
  expect(await screen.findByText('Aucun BL livré à facturer pour ce client.')).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'BL livrés à facturer' })).queryAllByRole('checkbox')).toHaveLength(0)
})

const OFS = [
  { id: 7, numero: 'OF-0007', quantite: 10, client_id: 5, client_nom: 'Delta Mécanique', produit_nom: 'Bague bronze Ø45' },
  { id: 8, numero: 'OF-0008', quantite: 4, client_id: 6, client_nom: 'Tunisie Câbles', produit_nom: 'Axe Ø120' },
]
const ofBase = (extra = {}) => ({ ...base(), 'GET /api/factures/eligible-ofs': OFS, 'GET /api/of/7': { id: 7, numero: 'OF-0007', produit_prix_snapshot: 25 }, 'GET /api/of/8': { id: 8, numero: 'OF-0008', produit_prix_snapshot: 0 }, ...extra })

test('an order without a price is flagged and needs a unit price before invoicing', async () => {
  const u = userEvent.setup()
  const calls = mockApi(ofBase({ 'POST /api/factures/from-of/8': { id: 32 } }))
  mount()
  await u.click(await screen.findByRole('button', { name: 'Depuis un ordre de fabrication' }))
  await u.click(screen.getByLabelText('Ordre de fabrication terminé'))
  await u.click(await screen.findByRole('option', { name: /OF-0008/ }))
  const warn = await screen.findByTestId('of-unpriced')
  expect(warn).toHaveTextContent('Cet ordre de fabrication n’a pas de prix')
  expect(within(warn).getByRole('link', { name: 'Fixer le prix sur l’ordre' })).toHaveAttribute('href', '/production/work-orders/8')
  await u.click(screen.getByRole('button', { name: 'Créer la facture' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Saisissez un prix unitaire HT supérieur à zéro.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  expect(screen.getByTestId('of-qty')).toHaveTextContent('4')
  expect(screen.getByTestId('of-unit-price')).toHaveTextContent('—')
  await u.type(within(warn).getByLabelText('Prix unitaire HT (TND)'), '12,5')
  expect(screen.getByTestId('of-unit-price')).toHaveTextContent('12,500')
  expect(screen.getByTestId('of-total-ht')).toHaveTextContent('50,000')
  await u.click(screen.getByRole('button', { name: 'Créer la facture' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices/32'))
  expect(calls.find((c) => c.path === '/api/factures/from-of/8')!.body).toEqual({ date_facture: isoToday(), date_echeance: addDays(isoToday(), 30), notes: null, prix_unitaire_ht: 12.5 })
})
test('a priced order shows no price warning', async () => {
  const u = userEvent.setup()
  const calls = mockApi(ofBase())
  mount()
  await u.click(await screen.findByRole('button', { name: 'Depuis un ordre de fabrication' }))
  await u.click(screen.getByLabelText('Ordre de fabrication terminé'))
  await u.click(await screen.findByRole('option', { name: /OF-0007/ }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/of/7')).toBe(true))
  expect(screen.queryByTestId('of-unpriced')).toBeNull()
  expect(screen.getByTestId('of-qty')).toHaveTextContent('10')
  await waitFor(() => expect(screen.getByTestId('of-unit-price')).toHaveTextContent('25,000'))
  expect(screen.getByTestId('of-total-ht')).toHaveTextContent('250,000')
})

test('a production order can be invoiced instead of delivery notes', async () => {
  const u = userEvent.setup()
  mockApi(ofBase())
  mount()
  await u.click(await screen.findByRole('button', { name: 'Depuis un ordre de fabrication' }))
  await u.click(screen.getByLabelText('Ordre de fabrication terminé'))
  expect(await screen.findByRole('option', { name: /OF-0007/ })).toHaveTextContent('Delta Mécanique')
  expect(screen.getByRole('option', { name: /OF-0008/ })).toHaveTextContent('Tunisie Câbles')
})
test('choosing an order shows what is invoiced and derives the due date from the customer', async () => {
  const u = userEvent.setup()
  mockApi(ofBase())
  mount()
  await u.click(await screen.findByRole('button', { name: 'Depuis un ordre de fabrication' }))
  await u.click(screen.getByLabelText('Ordre de fabrication terminé'))
  await u.click(await screen.findByRole('option', { name: /OF-0007/ }))
  expect(screen.getByTestId('of-billing')).toHaveTextContent('Bague bronze Ø45')
  expect(screen.getByTestId('of-qty')).toHaveTextContent('10')
  await waitFor(() => expect(screen.getByLabelText('Échéance')).toHaveValue(isoToDisplay(addDays(isoToday(), 45))))
})
test('creates from the order with the exact body and opens the invoice', async () => {
  const u = userEvent.setup()
  const calls = mockApi(ofBase({ 'POST /api/factures/from-of/7': { id: 31 } }))
  mount()
  await u.click(await screen.findByRole('button', { name: 'Depuis un ordre de fabrication' }))
  await u.click(screen.getByLabelText('Ordre de fabrication terminé'))
  await u.click(await screen.findByRole('option', { name: /OF-0007/ }))
  await u.type(screen.getByLabelText('Notes'), 'Série A')
  await u.click(screen.getByRole('button', { name: 'Créer la facture' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices/31'))
  expect(calls.find((c) => c.path === '/api/factures/from-of/7')!.body).toEqual({ date_facture: isoToday(), date_echeance: addDays(isoToday(), 45), notes: 'Série A' })
  expect(calls.some((c) => c.path === '/api/factures/from-bls')).toBe(false)
})
test('an order must be chosen, and an empty list is explained', async () => {
  const u = userEvent.setup()
  const calls = mockApi(ofBase({ 'GET /api/factures/eligible-ofs': [] }))
  mount()
  await u.click(await screen.findByRole('button', { name: 'Depuis un ordre de fabrication' }))
  expect(await screen.findByText('Aucun ordre de fabrication terminé à facturer.')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Créer la facture' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez un ordre de fabrication.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})

test('while delivery notes are loading the customer list says "Chargement…"', async () => {
  const u = userEvent.setup()
  let release: (v: unknown) => void = () => {}
  mockApi(base({ 'GET /api/factures/bl-a-facturer': () => new Promise((r) => { release = r }) }))
  mount()
  await u.click(await screen.findByLabelText('Client avec des BL à facturer'))
  expect(await screen.findByText('Chargement…')).toBeInTheDocument()
  release({ clients: A_FACTURER.clients, bls: [] })
  expect(await screen.findByRole('option', { name: /Delta Mécanique/ })).toBeInTheDocument()
})

test('the order preview is rendered by the server like the saved invoice, with the typed price', async () => {
  const u = userEvent.setup()
  mockApi(ofBase())
  mount()
  await u.click(await screen.findByRole('button', { name: 'Depuis un ordre de fabrication' }))
  await u.click(screen.getByLabelText('Ordre de fabrication terminé'))
  await u.click(await screen.findByRole('option', { name: /OF-0008/ }))
  await screen.findByTestId('of-unpriced')
  await u.click(screen.getByRole('button', { name: 'Aperçu PDF' }))
  expect(previewPdf).not.toHaveBeenCalled()
  await u.type(screen.getByLabelText('Prix unitaire HT (TND)'), '12,5')
  await u.click(screen.getByRole('button', { name: 'Aperçu PDF' }))
  await waitFor(() => expect(previewPdf).toHaveBeenCalledTimes(1))
  const [url, opts] = vi.mocked(previewPdf).mock.calls[0]
  expect(url).toBe('/api/factures/preview-of/8/pdf')
  expect(opts!.body).toEqual({ date_facture: isoToday(), date_echeance: addDays(isoToday(), 30), notes: null, prix_unitaire_ht: 12.5 })
})
