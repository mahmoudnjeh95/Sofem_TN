import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { isoToday } from '../../lib/dates'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FAC_DETAIL } from './facturesFixtures'
import { FactureDetailPage } from './FactureDetailPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/invoices/:id" element={<FactureDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/invoices/21')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows lines, VAT summary, totals, balance and source delivery notes', async () => {
  mockApi({ 'GET /api/factures/21': FAC_DETAIL })
  mount()
  expect(await screen.findByRole('heading', { name: /FAC-0021/ })).toBeInTheDocument()
  expect(screen.getByText('Axe transmission Ø120')).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Récapitulatif TVA' })).toHaveTextContent('47,975')
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/301[,.]475/)
  expect(screen.getByTestId('remaining').textContent).toMatch(/301[,.]475/)
  expect(screen.getAllByText('BL-0010').length).toBeGreaterThan(0)
})
test('on a phone each line is a card with its quantity, unit price and total', async () => {
  const real = window.matchMedia
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
  try {
    mockApi({ 'GET /api/factures/21': FAC_DETAIL })
    mount()
    const cards = await screen.findAllByTestId('line-card')
    expect(cards).toHaveLength(FAC_DETAIL.lignes.length)
    expect(cards[0]).toHaveTextContent('Axe transmission Ø120')
    expect(cards[0]).toHaveTextContent(/×/)
    expect(within(screen.getByRole('region', { name: 'Lignes' })).queryByRole('table')).toBeNull()
  } finally {
    window.matchMedia = real
  }
})
test('a draft can be issued', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/factures/21': FAC_DETAIL, 'PUT /api/factures/21/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Émettre la facture' }))
  expect(calls.some((c) => c.method === 'PUT')).toBe(false) // a legal act: asks first
  expect(screen.getByText(/document légal/)).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Oui, émettre la facture' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ statut: 'ENVOYEE' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Facture émise')
})
test('an approval or validation refusal on issue is shown to the user', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures/21': FAC_DETAIL, 'PUT /api/factures/21/statut': () => fail(409, 'Approbation requise au-delà de 5 000 TND') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Émettre la facture' }))
  await u.click(screen.getByRole('button', { name: 'Oui, émettre la facture' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Approbation requise')
})
test('an issued invoice has no issue button, shows payment progress and explains where to collect', async () => {
  mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut: 'PARTIELLE', montant_paye: 100, reste_a_payer: 201.475 } })
  mount()
  await screen.findByRole('heading', { name: /FAC-0021/ })
  expect(screen.queryByRole('button', { name: 'Émettre la facture' })).toBeNull()
  expect(screen.getByText('Partiellement payée')).toBeInTheDocument()
  expect(screen.getByTestId('remaining').textContent).toMatch(/201[,.]475/)
  expect(screen.getByText(/couvre plusieurs factures/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Enregistrer un paiement' })).toBeInTheDocument()
})
test('deleting a draft needs confirmation and returns to the list', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/factures/21': FAC_DETAIL, 'DELETE /api/factures/21': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler le brouillon' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(screen.getByRole('button', { name: 'Confirmer' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices'))
})
test('an issued invoice cannot be cancelled: it points to the credit note', async () => {
  mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut: 'ENVOYEE' } })
  mount()
  await screen.findByRole('heading', { name: /FAC-0021/ })
  expect(screen.queryByRole('button', { name: 'Annuler la facture' })).toBeNull()
  expect(screen.getByText(/établissez un avoir/)).toBeInTheDocument()
})
test('a cancelled invoice offers no actions', async () => {
  mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut: 'ANNULEE' } })
  mount()
  await screen.findByRole('heading', { name: /FAC-0021/ })
  for (const n of ['Émettre la facture', 'Annuler la facture', 'Annuler le brouillon']) expect(screen.queryByRole('button', { name: n })).toBeNull()
})
test('a missing invoice says so with a way back', async () => {
  mockApi({ 'GET /api/factures/21': () => fail(404, 'Facture introuvable') })
  mount()
  expect(await screen.findByText('Facture introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux factures' })).toHaveAttribute('href', '/sales/invoices')
})

const PREP = {
  facture: { id: 21 }, avoirs_ttc_deja: 0, ttc_max: 300,
  lignes: [
    { id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250, qte_retour_deja: 0, qte_retour_max: 2, ht_deja: 0, ht_max: 250, stockable: true },
    { id: 2, designation: 'Livraison', quantite: 1, prix_unitaire_ht: 60, montant_ht: 60, qte_retour_deja: 0, qte_retour_max: 1, ht_deja: 0, ht_max: 60, stockable: false },
  ],
}
const issued = { ...FAC_DETAIL, statut: 'ENVOYEE' }
const dlg = () => within(screen.getByRole('dialog'))
async function openCredit(extra: Record<string, unknown> = {}) {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/factures/21': issued, 'GET /api/avoirs/preparation/21': PREP, ...extra })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Créer un avoir' }))
  await dlg().findByText('Axe transmission Ø120')
  return { u, calls }
}

test('credit notes are offered on issued invoices only', async () => {
  mockApi({ 'GET /api/factures/21': FAC_DETAIL })
  const { unmount } = mount()
  await screen.findByRole('heading', { name: /FAC-0021/ })
  expect(screen.queryByRole('button', { name: 'Créer un avoir' })).toBeNull()
  unmount()
  mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut: 'ANNULEE' } })
  mount()
  await screen.findByRole('heading', { name: /FAC-0021/ })
  expect(screen.queryByRole('button', { name: 'Créer un avoir' })).toBeNull()
})
test('the form shows what is still creditable per line and in total', async () => {
  await openCredit()
  expect(dlg().getByText(/Montant maximal créditable/)).toHaveTextContent(/300/)
  const rows = dlg().getAllByRole('row')
  expect(within(rows[1]).getByLabelText('À créditer')).toHaveValue('0')
  expect(within(rows[1]).getByLabelText('Prix crédité HT')).toHaveValue('125')
})
test('posts the exact body: only lines with a quantity, price only if edited', async () => {
  const { u, calls } = await openCredit({ 'POST /api/avoirs': { id: 5, numero: 'AV-0005' } })
  const rows = dlg().getAllByRole('row')
  await u.clear(within(rows[1]).getByLabelText('À créditer'))
  await u.type(within(rows[1]).getByLabelText('À créditer'), '1')
  await u.type(dlg().getByLabelText('Motif de l’avoir'), 'Pièce défectueuse')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer l’avoir' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Avoir créé')
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    facture_id: 21, motif: 'Pièce défectueuse', date_avoir: isoToday(),
    lignes: [{ facture_ligne_id: 1, quantite: 1, action_stock: 'AUCUN' }],
  })
})
test('an edited credited price is sent', async () => {
  const { u, calls } = await openCredit({ 'POST /api/avoirs': { id: 5 } })
  const r1 = dlg().getAllByRole('row')[1]
  await u.clear(within(r1).getByLabelText('À créditer'))
  await u.type(within(r1).getByLabelText('À créditer'), '2')
  await u.clear(within(r1).getByLabelText('Prix crédité HT'))
  await u.type(within(r1).getByLabelText('Prix crédité HT'), '100')
  await u.type(dlg().getByLabelText('Motif de l’avoir'), 'Remise commerciale')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer l’avoir' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body.lignes[0]).toMatchObject({ prix_unitaire_ht: 100, quantite: 2 })
})
test('a reason, a quantity within the limit and a stockable line for stock actions are required', async () => {
  const { u, calls } = await openCredit()
  const r1 = dlg().getAllByRole('row')[1]
  await u.click(dlg().getByRole('button', { name: 'Enregistrer l’avoir' }))
  expect(await dlg().findByText('Indiquez le motif (3 caractères minimum).')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Motif de l’avoir'), 'Erreur')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer l’avoir' }))
  expect(await dlg().findByText('Saisissez une quantité à créditer sur au moins une ligne.')).toBeInTheDocument()
  await u.clear(within(r1).getByLabelText('À créditer'))
  await u.type(within(r1).getByLabelText('À créditer'), '5')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer l’avoir' }))
  expect(await dlg().findByText(/dépasse la quantité encore créditable \(2\)/)).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('a server refusal is shown in the form', async () => {
  const { u } = await openCredit({ 'POST /api/avoirs': () => fail(409, 'Période clôturée') })
  const r1 = dlg().getAllByRole('row')[1]
  await u.clear(within(r1).getByLabelText('À créditer'))
  await u.type(within(r1).getByLabelText('À créditer'), '1')
  await u.type(dlg().getByLabelText('Motif de l’avoir'), 'Erreur de prix')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer l’avoir' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Période clôturée')
})
test('an invoice without lines is credited by amount', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/factures/21': issued, 'GET /api/avoirs/preparation/21': { ...PREP, lignes: [] }, 'POST /api/avoirs': { id: 6 } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Créer un avoir' }))
  await u.type(await dlg().findByLabelText('Montant HT à créditer'), '40')
  await u.type(dlg().getByLabelText('Taux de TVA (%)'), '19')
  await u.type(dlg().getByLabelText('Désignation'), 'Geste commercial')
  await u.type(dlg().getByLabelText('Motif de l’avoir'), 'Geste commercial')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer l’avoir' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ facture_id: 21, motif: 'Geste commercial', date_avoir: isoToday(), montant_ht: 40, taux_tva: 19, designation: 'Geste commercial' })
})

test('when nothing is creditable the form says so and cannot be saved', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures/21': issued, 'GET /api/avoirs/preparation/21': { ...PREP, ttc_max: 0, lignes: [] } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Créer un avoir' }))
  expect(await dlg().findByText(/Rien à créditer sur cette facture/)).toBeInTheDocument()
  expect(dlg().getByRole('button', { name: 'Enregistrer l’avoir' })).toBeDisabled()
})
test('a cheque awaiting collection is shown, and is not offered for allocation a second time', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut: 'ENVOYEE', client_id: 3, en_attente: 301.475, en_attente_numeros: 'ENC-2026-004 (CHEQUE)' } })
  mount()
  expect((await screen.findByTestId('pending')).textContent).toMatch(/301[,.]475/)
  await u.click(screen.getByRole('button', { name: 'Enregistrer un paiement' }))
  const note = await screen.findByRole('note')
  expect(note).toHaveTextContent('ENC-2026-004 (CHEQUE)')
  expect(note).toHaveTextContent(/301[,.]475/)
  expect(screen.getByLabelText('Montant reçu')).toHaveValue('')
})

test('deleting a draft cannot be confirmed twice', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/factures/21': FAC_DETAIL, 'DELETE /api/factures/21': () => new Promise(() => {}) })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler le brouillon' }))
  const ok = screen.getByRole('button', { name: 'Confirmer' })
  await u.click(ok)
  await waitFor(() => expect(ok).toBeDisabled())
  expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)
})
test('an issue date changed then abandoned is not used the next time', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures/21': FAC_DETAIL })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Émettre la facture' }))
  const before = (screen.getByLabelText('Date de la facture') as HTMLInputElement).value
  await u.clear(screen.getByLabelText('Date de la facture'))
  await u.type(screen.getByLabelText('Date de la facture'), '02/01/2026')
  await u.click(screen.getByRole('button', { name: 'Annuler' }))
  await u.click(screen.getByRole('button', { name: 'Émettre la facture' }))
  expect(screen.getByLabelText('Date de la facture')).toHaveValue(before)
})
test('the price of an issued invoice is changed by a manager only, that of a draft also by finance', async () => {
  const pencil = { name: /Changer le prix/ }
  const see = async (role: string, statut: string) => {
    localStorage.setItem('token', 'x'); localStorage.setItem('role', role)
    mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut } })
    const r = mount()
    await screen.findByRole('heading', { name: /FAC-0021/ })
    const n = screen.queryAllByRole('button', pencil).length
    r.unmount()
    return n
  }
  expect(await see('FINANCE', 'ENVOYEE')).toBe(0)
  expect(await see('FINANCE', 'BROUILLON')).toBeGreaterThan(0)
  expect(await see('MANAGER', 'PAYEE')).toBeGreaterThan(0)
  expect(await see('ADMIN', 'ANNULEE')).toBe(0)
})
