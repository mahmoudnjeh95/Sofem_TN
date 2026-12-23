import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { addDays, isoToday } from '../../lib/dates'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { DevisFormPage } from './DevisFormPage'
import { isoToDisplay } from '../../components/dateText'

const CLIENTS = [
  { id: 5, code: 'C001', nom: 'Delta Mécanique', ville: 'Sfax', adresse: 'Route de Gabès km 4', mode_reglement: 'Virement', delai_paiement_jours: 30, plafond_credit: 5000, actif: true },
  { id: 6, code: 'C002', nom: 'Tunisie Câbles', ville: 'Tunis', actif: true },
]
const PRODUITS = [
  { id: 1, code: 'AX-120', nom: 'Axe transmission Ø120', unite: 'pièce', prix_vente_ht: 125, famille: 'Arbres' },
  { id: 2, code: 'PL-S355', nom: 'Plaque acier S355', unite: 'm²', prix_vente_ht: 96, famille: 'Tôlerie' },
]
const SETTINGS = { tva_rate: '19', fodec_rate: '1', timbre_montant: '1' }
const base = { 'GET /api/clients': CLIENTS, 'GET /api/produits': PRODUITS, 'GET /api/settings/flat': SETTINGS }

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () =>
  renderWithProviders(<><Routes><Route path="/sales/quotes/new" element={<DevisFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/quotes/new')

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

const row = () => screen.getAllByRole('row')[1]
async function pickClient(u: ReturnType<typeof userEvent.setup>, name: string) {
  await u.click(screen.getByLabelText('Client'))
  await u.keyboard(name)
  await u.click(screen.getByRole('option', { name: new RegExp('^' + name) }))
}
async function pickItem(u: ReturnType<typeof userEvent.setup>, r: HTMLElement, text: string) {
  await u.click(within(r).getByLabelText('Article'))
  await u.keyboard(text)
  // A catalogue item, not the "Créer « … »" row offered for a new product
  await u.click(screen.getAllByRole('option', { name: new RegExp(text, 'i') }).filter((o) => !o.textContent?.startsWith('Créer'))[0])
}

test('picking an item auto-fills designation and price; totals follow the server formula', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  expect(within(row()).getByLabelText('Désignation')).toHaveValue('Axe transmission Ø120')
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('125')
  await u.clear(within(row()).getByLabelText('Qté'))
  await u.type(within(row()).getByLabelText('Qté'), '2')
  await waitFor(() => expect(screen.getByTestId('total-ht').textContent).toMatch(/250[,.]000/))
  expect(screen.getByTestId('total-fodec').textContent).toMatch(/2[,.]500/)
  expect(screen.getByTestId('total-tva').textContent).toMatch(/47[,.]975/)
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/301[,.]475/)
  // phones: the total is labelled and the VAT it carries is spelled out under it
  expect(screen.getByText('Total TTC')).toBeInTheDocument()
  expect(screen.getByTestId('total-breakdown-mobile').textContent).toMatch(/Total HT 250[,.]000.*FODEC 2[,.]500.*TVA 47[,.]975.*Timbre fiscal 1[,.]000/)
})
test('totals use the VAT rate from settings, not a hard-coded 19', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/settings/flat': { tva_rate: '7', fodec_rate: '0', timbre_montant: '0' } })
  mount()
  await pickItem(u, row(), 'axe')
  await waitFor(() => expect(screen.getByTestId('total-ttc').textContent).toMatch(/133[,.]750/))
})
test('a hand-edited price survives choosing another item, the description follows the item', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  const price = within(row()).getByLabelText('Prix unitaire HT')
  await u.clear(price)
  await u.type(price, '99')
  await pickItem(u, row(), 'plaque')
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('99')
  expect(within(row()).getByLabelText('Désignation')).toHaveValue('Plaque acier S355')
})
test('choosing a customer shows its payment details', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  const card = await screen.findByRole('region', { name: 'Fiche client' })
  expect(card).toHaveTextContent('Route de Gabès km 4')
  expect(card).toHaveTextContent('Virement')
  expect(card).toHaveTextContent('30 jours')
})
test('a customer with no payment details leaves the card honest, not blank', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Tunisie')
  expect(await screen.findByRole('region', { name: 'Fiche client' })).toHaveTextContent('Non renseigné')
})
test('validity date follows the quote date (+30 days) until edited by hand', async () => {
  mockApi(base)
  mount()
  const date = await screen.findByLabelText('Date')
  const valid = screen.getByLabelText('Valable jusqu’au')
  expect(valid).toHaveValue(isoToDisplay(addDays(isoToday(), 30)))
  await userEvent.setup().clear(date)
  await userEvent.setup().type(date, '2027-01-10')
  await waitFor(() => expect(valid).toHaveValue('09/02/2027'))
})
test('saves with the exact API body and opens the new quote', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/devis': { id: 12, numero: 'DEV-0012' } })
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await pickItem(u, row(), 'axe')
  await u.clear(within(row()).getByLabelText('Qté'))
  await u.type(within(row()).getByLabelText('Qté'), '2')
  await u.type(screen.getByLabelText('Notes'), 'Livraison sous 15 j')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes/12'))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/devis')!.body).toEqual({
    client_id: 5, client_nom: null, date_devis: isoToday(), date_validite: addDays(isoToday(), 30), notes: 'Livraison sous 15 j',
    lignes: [{ produit_id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125 }],
  })
})
test('a prospect typed in the customer box is sent as client_nom without client_id', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/devis': { id: 13 } })
  mount()
  await screen.findByLabelText('Client')
  await u.click(screen.getByLabelText('Client'))
  await u.keyboard('Prospect Zed')
  await u.click(screen.getByRole('option', { name: /Créer « Prospect Zed »/ }))
  await pickItem(u, row(), 'axe')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/devis')).toBe(true))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/devis')!.body).toMatchObject({ client_id: null, client_nom: 'Prospect Zed' })
})
test('free-text lines work without a catalogue item (produit_id null)', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/devis': { id: 14 } })
  mount()
  await screen.findByLabelText('Client')
  await u.type(within(row()).getByLabelText('Désignation'), 'Prestation sur plan')
  await u.type(within(row()).getByLabelText('Prix unitaire HT'), '300')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/devis')).toBe(true))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/devis')!.body.lignes).toEqual([{ produit_id: null, designation: 'Prestation sur plan', quantite: 1, prix_unitaire_ht: 300 }])
})
test('without a described line nothing is posted and the user is told why', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Ajoutez au moins une ligne avec une désignation.')
  expect(calls.some((c) => c.method === 'POST' && c.path === '/api/devis')).toBe(false)
})
test('blank extra lines are ignored on save', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/devis': { id: 15 } })
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  await u.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/devis')).toBe(true))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/devis')!.body.lignes).toHaveLength(1)
})
test('lines can be removed but the last one stays', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await u.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
  expect(screen.getAllByRole('row').length).toBe(3)
  await u.click(screen.getAllByRole('button', { name: 'Supprimer la ligne' })[0])
  await u.click(screen.getAllByRole('button', { name: 'Supprimer la ligne' })[0])
  expect(screen.getAllByRole('row').length).toBe(2)
})
test('a server error is shown and the form is kept', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/devis': () => fail(400, 'Au moins une ligne est requise') })
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Au moins une ligne est requise')
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes/new')
})

test('pasting item codes and quantities from Excel creates lines with description and price filled in', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await u.click(within(row()).getByLabelText('Article'))
  await screen.findByRole('option', { name: /Axe transmission/ }) // catalogue loaded
  await u.paste('AX-120\t\t2\nPL-S355\t\t3')
  const rows = screen.getAllByRole('row')
  expect(rows).toHaveLength(3)
  expect(within(rows[1]).getByLabelText('Désignation')).toHaveValue('Axe transmission Ø120')
  expect(within(rows[1]).getByLabelText('Prix unitaire HT')).toHaveValue('125')
  expect(within(rows[2]).getByLabelText('Désignation')).toHaveValue('Plaque acier S355')
  await waitFor(() => expect(screen.getByTestId('total-ht').textContent).toMatch(/538[,.]000/))
})
test('Enter in the quantity cell moves down and creates the next line, like a spreadsheet', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await u.click(within(row()).getByLabelText('Qté'))
  await u.keyboard('{Enter}')
  expect(screen.getAllByRole('row')).toHaveLength(3)
  expect(within(screen.getAllByRole('row')[2]).getByLabelText('Qté')).toHaveFocus()
})

test('the price comes from the pricing engine for this customer and quantity (marked auto)', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/pricing/quote': { unit_price: 112.5, total: 112.5, quantity: 1, steps: [] } })
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await pickItem(u, row(), 'axe')
  await waitFor(() => expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('112,5'))
  expect(within(row()).getByLabelText('Prix unitaire HT').closest('td')).toHaveAttribute('data-auto', 'true')
  expect(calls.filter((c) => c.path === '/api/pricing/quote').pop()!.body).toEqual({ produit_id: 1, client_id: 5, quantity: 1, base_price: 125 })
})
test('a quantity change re-prices automatically (volume conditions)', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/pricing/quote': (c: { body: { quantity: number } }) => ({ unit_price: c.body.quantity >= 10 ? 100 : 125, total: 0, quantity: c.body.quantity, steps: [] }) })
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  await u.clear(within(row()).getByLabelText('Qté'))
  await u.type(within(row()).getByLabelText('Qté'), '10')
  await waitFor(() => expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('100'))
  expect(calls.filter((c) => c.path === '/api/pricing/quote').length).toBeGreaterThan(0)
})
test('a price typed by hand is never overwritten by the engine', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/pricing/quote': { unit_price: 50, total: 50, quantity: 1, steps: [] } })
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  const price = within(row()).getByLabelText('Prix unitaire HT')
  await u.clear(price)
  await u.type(price, '99')
  await u.clear(within(row()).getByLabelText('Qté'))
  await u.type(within(row()).getByLabelText('Qté'), '3')
  await new Promise((r) => setTimeout(r, 600))
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('99')
})
test('if the pricing service fails the catalogue price stays', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/pricing/quote': () => fail(500, 'boom') })
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  await new Promise((r) => setTimeout(r, 600))
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('125')
})

test('a slow price lookup that lands after the user started editing the price does not overwrite it', async () => {
  const u = userEvent.setup()
  let release: (v: unknown) => void = () => {}
  mockApi({ ...base, 'POST /api/pricing/quote': () => new Promise((r) => { release = r }) })
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  const price = within(row()).getByLabelText('Prix unitaire HT')
  await waitFor(() => expect(price).toHaveValue('125'))
  await new Promise((r) => setTimeout(r, 400)) // the lookup is now in flight
  await u.clear(price)
  release({ unit_price: 50, total: 50, quantity: 1, steps: [] })
  await new Promise((r) => setTimeout(r, 200))
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('')
})
test('a line typed by hand (no catalogue item) is flagged: it cannot be delivered or invoiced', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByLabelText('Client')
  await u.type(within(row()).getByLabelText('Désignation'), 'Montage sur site')
  expect(await screen.findByTestId('free-text-warning')).toHaveTextContent('Montage sur site')
  await pickItem(u, row(), 'axe')
  expect(screen.queryByTestId('free-text-warning')).toBeNull()
})
test('the PDF preview posts the form being typed and saves nothing', async () => {
  const u = userEvent.setup()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  const calls = mockApi({ ...base, 'POST /api/devis/preview/pdf': new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }) })
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  await u.click(screen.getByRole('button', { name: 'Aperçu PDF' }))
  await waitFor(() => expect(open).toHaveBeenCalledWith('blob:preview', '_blank', 'noopener'))
  const sent = calls.find((c) => c.path === '/api/devis/preview/pdf')!
  expect(sent.method).toBe('POST')
  expect((sent.body as { lignes: unknown[] }).lignes).toHaveLength(1)
  expect(calls.some((c) => c.method === 'POST' && c.path === '/api/devis')).toBe(false)
  open.mockRestore()
})
test('allowed to create products: a product not in the catalogue opens a popup, is created and goes on the line', async () => {
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'ADMIN')
  const u = userEvent.setup()
  let created = false
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } })
  const calls = mockApi({
    ...base, 'GET /api/materiaux': [],
    'GET /api/produits': () => json(created ? [...PRODUITS, { id: 99, code: 'SOFEM-099', nom: 'Carter CX-9', unite: 'pièce', prix_vente_ht: 80 }] : PRODUITS),
    'POST /api/produits': () => { created = true; return json({ id: 99, code: 'SOFEM-099' }) },
    'POST /api/devis': { id: 21 },
  })
  mount()
  await pickClient(u, 'Delta')
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard('Carter CX-9')
  await u.click(screen.getByRole('option', { name: /Créer « Carter CX-9 »/ }))
  const dlg = within(await screen.findByRole('dialog', { name: 'Nouveau produit' }))
  expect(dlg.getByLabelText('Désignation')).toHaveValue('Carter CX-9')
  await u.click(dlg.getByRole('button', { name: 'Créer le produit' }))
  expect(await dlg.findByText(/Choisissez l.unité/)).toBeInTheDocument()
  expect(dlg.getByText(/Indiquez le prix de vente/)).toBeInTheDocument()
  await u.type(dlg.getByLabelText('Unité'), 'pièce')
  await u.click(await screen.findByRole('option', { name: 'pièce' }))
  await u.type(dlg.getByLabelText('Prix de vente HT'), '80')
  await u.click(dlg.getByRole('button', { name: 'Créer le produit' }))
  expect(await screen.findByText(/Produit « Carter CX-9 » créé au catalogue/)).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/produits')!.body).toEqual({ nom: 'Carter CX-9', unite: 'pièce', prix_vente_ht: 80, famille: null, materiau_id: null })
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/devis')).toBe(true))
  expect((calls.find((c) => c.method === 'POST' && c.path === '/api/devis')!.body as { lignes: unknown[] }).lignes[0]).toMatchObject({ produit_id: 99, designation: 'Carter CX-9', prix_unitaire_ht: 80 })
})

test('"Dupliquer" opens a NEW quote prefilled from the source (customer, lines, notes) and dated today', async () => {
  const calls = mockApi({ ...base, 'GET /api/devis/9': { id: 9, numero: 'DEV-0009', client_id: 5, date_devis: '2025-01-02', date_validite: '2025-02-01', notes: 'Livraison franco', statut: 'ENVOYE', lignes: [{ id: 1, produit_id: 1, designation: 'Axe transmission Ø120', quantite: 3, prix_unitaire_ht: 111 }] }, 'POST /api/devis': { id: 77, numero: 'DEV-0077' }, 'POST /api/pricing/quote': { unit_price: 111 } })
  const u = userEvent.setup()
  renderWithProviders(<><Routes><Route path="/sales/quotes/new" element={<DevisFormPage />} /><Route path="/sales/quotes/:id" element={<p>détail</p>} /></Routes></>, '/sales/quotes/new?from=9')
  expect(await screen.findByText(/Copie du devis DEV-0009/)).toBeInTheDocument()
  expect(screen.getByLabelText('Client')).toHaveValue('Delta Mécanique')
  expect(screen.getByLabelText('Notes')).toHaveValue('Livraison franco')
  expect(within(row()).getByLabelText('Désignation')).toHaveValue('Axe transmission Ø120')
  expect(within(row()).getByLabelText('Qté')).toHaveValue('3')
  await u.click(screen.getAllByRole('button', { name: /Enregistrer/ })[0])
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/devis')).toBe(true))
  const post = calls.find((c) => c.method === 'POST' && c.path === '/api/devis')!
  expect(post.body.date_devis).toBe(isoToday())
  expect(post.body.date_validite).toBe(addDays(isoToday(), 30))
  expect(post.body.lignes).toEqual([expect.objectContaining({ produit_id: 1, quantite: 3, prix_unitaire_ht: 111 })])
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
})

test('warns, without blocking, when this document would exceed the customer credit limit', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/clients/5/situation': { plafond_credit: 5000, encours: { total: 4900 }, depasse: false }, 'POST /api/pricing/quote': { unit_price: 125 } })
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await pickItem(u, row(), 'axe')
  expect(await screen.findByTestId('credit-warning')).toHaveTextContent(/Plafond de crédit dépassé/)
  expect(screen.getByRole('button', { name: /Enregistrer/ })).toBeEnabled()
})
test('no credit warning when the role cannot read the customer situation (403)', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/clients/5/situation': () => fail(403, 'Accès refusé'), 'POST /api/pricing/quote': { unit_price: 125 } })
  mount()
  await screen.findByLabelText('Client')
  await pickClient(u, 'Delta')
  await pickItem(u, row(), 'axe')
  await screen.findByTestId('total-ttc')
  expect(screen.queryByTestId('credit-warning')).toBeNull()
})

test('editing a saved quote: leaving asks only when something was changed', async () => {
  const u = userEvent.setup()
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const quote = { id: 4, numero: 'DV-4', client_id: 5, date_devis: '2026-12-01', date_validite: '2026-12-31', notes: '', statut: 'BROUILLON', lignes: [{ produit_id: 1, designation: 'Axe', quantite: 2, prix_unitaire_ht: 125 }] }
  mockApi({ ...base, 'GET /api/devis/4': quote })
  renderWithProviders(<><Routes><Route path="/sales/quotes/:id/edit" element={<DevisFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/quotes/4/edit')
  const qty = await screen.findByDisplayValue('2')
  const loaded = () => new Event('beforeunload', { cancelable: true })
  const before = loaded(); window.dispatchEvent(before)
  expect(before.defaultPrevented).toBe(false)
  await u.clear(qty); await u.type(qty, '3')
  await u.click(screen.getAllByRole('link', { name: /Devis/ })[0])
  expect(ask).toHaveBeenCalled()
  expect(screen.getByTestId('loc')).toHaveTextContent('/sales/quotes/4/edit')
  ask.mockRestore()
})
test('editing: the save carries the version the form was opened with; after a conflict the user reloads and saves', async () => {
  const conflict = () => new Response(JSON.stringify({ ok: false, code: 'HTTP_409', error: { code: 'VERSION_CONFLICT', error: 'Ce document a été modifié par quelqu\u2019un d\u2019autre depuis que vous l\u2019avez ouvert', current_version: 4 } }),
    { status: 409, headers: { 'content-type': 'application/json' } })
  const doc = (version: number, notes: string) => ({ id: 9, numero: 'DEV-0009', version, client_id: 5, date_devis: '2026-11-02', date_validite: '2026-12-01', notes, statut: 'BROUILLON',
    lignes: [{ id: 1, produit_id: 1, designation: 'Axe transmission Ø120', quantite: 3, prix_unitaire_ht: 111 }] })
  let current = doc(3, 'Version de départ')
  let puts = 0
  const calls = mockApi({ ...base, 'GET /api/devis/9': () => current, 'POST /api/pricing/quote': { unit_price: 111 },
    'PUT /api/devis/9': () => (++puts === 1 ? conflict() : { id: 9, numero: 'DEV-0009', version: 5 }) })
  const u = userEvent.setup()
  renderWithProviders(<><Routes><Route path="/sales/quotes/:id/edit" element={<DevisFormPage />} /><Route path="/sales/quotes/:id" element={<p>détail</p>} /></Routes></>, '/sales/quotes/9/edit')
  await waitFor(() => expect(screen.getByLabelText('Notes')).toHaveValue('Version de départ'))

  current = doc(4, 'Modifié par un collègue')                                      // someone else saves meanwhile
  await u.click(screen.getAllByRole('button', { name: /Enregistrer/ })[0])
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('modifié par quelqu\u2019un d\u2019autre')
  const puts1 = calls.filter((c) => c.method === 'PUT')
  expect(puts1).toHaveLength(1)
  expect(puts1[0].headers['If-Match']).toBe('"3"')                                  // the version it was opened with

  await u.click(within(alert).getByRole('button', { name: 'Recharger la dernière version' }))
  await waitFor(() => expect(screen.getByLabelText('Notes')).toHaveValue('Modifié par un collègue'))
  expect(screen.queryByRole('alert')).toBeNull()

  await u.click(screen.getAllByRole('button', { name: /Enregistrer/ })[0])
  await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2))
  expect(calls.filter((c) => c.method === 'PUT')[1].headers['If-Match']).toBe('"4"')   // now the reloaded version
  expect(await screen.findByText('détail')).toBeInTheDocument()
})

test('the last price given to the customer is shown and can be taken', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/pricing/last-prices': [{ produit_id: 1, prix: '118.500', quantite: '4', date: '2026-10-02', numero: 'CMD-0031' }] })
  mount()
  await screen.findByLabelText('Client')
  await pickItem(u, row(), 'axe')
  expect(calls.some((c) => c.path === '/api/pricing/last-prices')).toBe(false) // no customer yet
  await pickClient(u, 'Delta')
  const last = within(await screen.findByRole('region', { name: 'Derniers prix pour ce client' }))
  expect(last.getByText(/118[,.]500.*qté 4.*02\/10\/2026, CMD-0031/)).toBeInTheDocument()
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('125') // nothing changes by itself
  await u.click(last.getByRole('button', { name: /Reprendre/ }))
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('118,5')
  expect(last.queryByRole('button', { name: /Reprendre/ })).toBeNull()
})
test('a copied quote points out the lines whose price is no longer today’s', async () => {
  const u = userEvent.setup()
  mockApi({
    ...base, 'GET /api/pricing/last-prices': () => fail(500, 'x'),
    'POST /api/pricing/quote': ({ body }: any) => ({ unit_price: body.base_price }),
    'GET /api/devis/9': { id: 9, numero: 'DV-0009', client_id: 5, statut: 'ENVOYE', lignes: [
      { produit_id: 1, designation: 'Axe', quantite: 2, prix_unitaire_ht: 100 }, { produit_id: 2, designation: 'Plaque', quantite: 1, prix_unitaire_ht: 96 }] },
  })
  renderWithProviders(<Routes><Route path="/sales/quotes/new" element={<DevisFormPage />} /></Routes>, '/sales/quotes/new?from=9')
  const box = within(await screen.findByRole('region', { name: 'Prix changés depuis le devis copié' }))
  expect(box.getAllByRole('listitem')).toHaveLength(1)
  expect(box.getByText(/Axe : 100[,.]000.*125[,.]000/)).toBeInTheDocument()
  await u.click(box.getByRole('button', { name: /Reprendre/ }))
  expect(within(row()).getByLabelText('Prix unitaire HT')).toHaveValue('125')
  expect(screen.queryByRole('region', { name: 'Prix changés depuis le devis copié' })).toBeNull()
})
