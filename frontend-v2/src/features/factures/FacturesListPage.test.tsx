import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FAC, STATS } from './facturesFixtures'
import { FacturesListPage } from './FacturesListPage'

const LIST = [FAC, { ...FAC, id: 22, numero: 'FAC-0022', statut: 'PAYEE', montant_paye: 301.475, reste_a_payer: 0, client_name: 'Tunisie Câbles' }]
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/invoices" element={<FacturesListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/invoices')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('shows headline totals from the stats endpoint and the invoices', async () => {
  mockApi({ 'GET /api/factures': LIST, 'GET /api/factures/stats': STATS })
  mount()
  expect(await screen.findByText('FAC-0021')).toBeInTheDocument()
  expect((await screen.findAllByText(/1\D?800/)).length).toBeGreaterThan(0) // still to collect (tile and table)
  expect(screen.getByText('Reste à encaisser')).toBeInTheDocument()
  expect(screen.getByText('Brouillon')).toBeInTheDocument()
  expect(screen.getByText('Payée')).toBeInTheDocument()
})
test('list still works when the stats call fails', async () => {
  mockApi({ 'GET /api/factures': LIST, 'GET /api/factures/stats': () => fail(500, 'stats cassées') })
  mount()
  expect(await screen.findByText('FAC-0021')).toBeInTheDocument()
})
test('status filter is a translated dropdown', async () => {
  const u = userEvent.setup()
  // Server mode: the status filter is sent to the API, which does the filtering.
  const byStatus = (field: string) => ({ url }: { url: string }) => { const s = new URL(url, 'http://x').searchParams.get('statut'); return s ? LIST.filter((r: any) => r[field] === s) : LIST }
  const calls = mockApi({ 'GET /api/factures': byStatus('statut'), 'GET /api/factures/stats': STATS })
  mount()
  await screen.findByText('FAC-0021')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Payée' }))
  await waitFor(() => expect(bodyRows()).toHaveLength(1))
  expect(calls.filter((c) => c.path === '/api/factures').at(-1)!.url).toContain('statut=PAYEE')
})
test('row click opens the invoice and New is a link to the form', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures': LIST, 'GET /api/factures/stats': STATS })
  mount()
  expect(await screen.findByRole('link', { name: 'Nouvelle facture' })).toHaveAttribute('href', '/sales/invoices/new')
  await u.click(await screen.findByText('FAC-0022'))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices/22')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/factures': () => fail(403, 'Accès refusé'), 'GET /api/factures/stats': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('bulk: only ticked drafts are cancelled, after a confirmation; refusals are reported', async () => {
  const u = userEvent.setup()
  const rows = [FAC, { ...FAC, id: 23, numero: 'FAC-0023', statut: 'BROUILLON' }, { ...FAC, id: 24, numero: 'FAC-0024', statut: 'ENVOYEE' }].map((f, i) => (i === 0 ? { ...f, statut: 'BROUILLON' } : f))
  const calls = mockApi({ 'GET /api/factures': rows, 'GET /api/factures/stats': STATS, 'PUT /api/factures/21/statut': {}, 'PUT /api/factures/23/statut': () => fail(409, 'Période clôturée') })
  mount()
  await screen.findByText('FAC-0021')
  for (const n of ['FAC-0021', 'FAC-0023', 'FAC-0024']) await u.click(screen.getByRole('checkbox', { name: `Sélectionner ${n}` }))
  await u.click(screen.getByRole('button', { name: /Annuler les brouillons \(2\)/ }))
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)   // nothing before the confirmation
  await u.click(screen.getByRole('button', { name: 'Oui, annuler' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/1 traité.*1 refusé.*Période clôturée/)
  expect(calls.filter((c) => c.method === 'PUT').map((c) => `${c.path} ${c.body.statut}`)).toEqual(['/api/factures/21/statut ANNULEE', '/api/factures/23/statut ANNULEE'])
  expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices')
})
test('with only issued invoices ticked the cancel button is disabled', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures': [{ ...FAC, statut: 'ENVOYEE' }], 'GET /api/factures/stats': STATS })
  mount()
  await screen.findByText('FAC-0021')
  await u.click(screen.getByRole('checkbox', { name: 'Sélectionner FAC-0021' }))
  expect(screen.getByRole('button', { name: /Annuler les brouillons \(0\)/ })).toBeDisabled()
})

const prep = (over: object = {}) => ({ lignes: [{ id: 1, designation: 'Axe', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250, qte_retour_deja: 0, qte_retour_max: 2, ht_max: 250, stockable: true }], ttc_max: 300, avoirs_ttc_deja: 0, ...over })
test('bulk credit note: eligible rows only, common reason required, one request per invoice, refusals named', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE')
  const u = userEvent.setup()
  const rows = [
    { ...FAC, id: 31, numero: 'FAC-0031', statut: 'ENVOYEE' },
    { ...FAC, id: 32, numero: 'FAC-0032', statut: 'PAYEE' },
    { ...FAC, id: 33, numero: 'FAC-0033', statut: 'ENVOYEE', montant_avoir: 300.475 },   // fully credited
    { ...FAC, id: 34, numero: 'FAC-0034', statut: 'ANNULEE' },
    { ...FAC, id: 35, numero: 'FAC-0035', statut: 'BROUILLON' },
  ]
  const calls = mockApi({
    'GET /api/factures': rows, 'GET /api/factures/stats': STATS,
    'GET /api/avoirs/preparation/31': prep(), 'GET /api/avoirs/preparation/32': prep(),
    'POST /api/avoirs': ({ body }: { body: any }) => (body.facture_id === 32 ? fail(409, 'Période clôturée') : { id: 1, numero: 'AV-2026-001' }),
  })
  mount()
  await screen.findByText('FAC-0031')
  for (const r of rows) await u.click(screen.getByRole('checkbox', { name: `Sélectionner ${r.numero}` }))
  await u.click(screen.getByRole('button', { name: 'Annuler par avoir (2)' }))
  const dlg = await screen.findByRole('dialog', { name: 'Annuler par avoir ?' })
  expect(dlg).toHaveTextContent(/solde restant.*2 facture/)
  const ok = within(dlg).getByRole('button', { name: 'Créer 2 avoirs' })
  expect(ok).toBeDisabled()                                   // reason required
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  await u.type(within(dlg).getByLabelText('Motif commun (obligatoire)'), 'Erreur de facturation')
  await u.click(ok)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/1 traité.*4 refusé/)
  expect(alert).toHaveTextContent('FAC-0032 : Période clôturée')
  for (const n of ['FAC-0033', 'FAC-0034', 'FAC-0035']) expect(alert).toHaveTextContent(`${n} : non éligible`)
  const posts = calls.filter((c) => c.method === 'POST')
  expect(posts.map((c) => c.body.facture_id)).toEqual([31, 32])
  expect(posts[0].body).toMatchObject({ motif: 'Erreur de facturation', lignes: [{ facture_ligne_id: 1, quantite: 2, action_stock: 'AUCUN' }] })
})
test('bulk credit note: partly credited and header-only invoices are credited for what is left, exhausted ones are refused by number', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'MANAGER')
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/factures': [{ ...FAC, id: 21, numero: 'FAC-0021', statut: 'ENVOYEE' }, { ...FAC, id: 22, numero: 'FAC-0022', statut: 'ENVOYEE' }, { ...FAC, id: 23, numero: 'FAC-0023', statut: 'ENVOYEE' }],
    'GET /api/factures/stats': STATS,
    'GET /api/avoirs/preparation/21': prep({ avoirs_ttc_deja: 50, ttc_max: 250, lignes: [{ ...prep().lignes[0], qte_max: 1, ht_max: 125 }] }),
    'GET /api/avoirs/preparation/22': prep({ lignes: [], sans_lignes: true, ht_max: 80, ttc_max: 95 }),
    'GET /api/avoirs/preparation/23': prep({ lignes: [], sans_lignes: true, ht_max: 0, ttc_max: 0 }),
    'POST /api/avoirs': { id: 1, numero: 'AV-2026-001' },
  })
  mount()
  await screen.findByText('FAC-0021')
  for (const n of ['FAC-0021', 'FAC-0022', 'FAC-0023']) await u.click(screen.getByRole('checkbox', { name: `Sélectionner ${n}` }))
  await u.click(screen.getByRole('button', { name: 'Annuler par avoir (3)' }))
  await u.type(await screen.findByLabelText('Motif commun (obligatoire)'), 'Retour client')
  await u.click(screen.getByRole('button', { name: 'Créer 3 avoirs' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('FAC-0023 : plus rien à créditer')
  const posts = calls.filter((c) => c.method === 'POST')
  expect(posts.map((c) => c.body)).toMatchObject([
    { facture_id: 21, lignes: [{ facture_ligne_id: 1, quantite: 1, action_stock: 'AUCUN' }] },
    { facture_id: 22, montant_ht: 80 },
  ])
})
test('roles outside the policy never see the credit note action', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'SALES_REP')
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures': [{ ...FAC, statut: 'ENVOYEE' }], 'GET /api/factures/stats': STATS })
  mount()
  await screen.findByText('FAC-0021')
  await u.click(screen.getByRole('checkbox', { name: 'Sélectionner FAC-0021' }))
  expect(screen.queryByRole('button', { name: /Annuler par avoir/ })).toBeNull()
})

test('bulk credit note: a reason typed then abandoned is not kept for the next selection', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE')
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures': [{ ...FAC, id: 31, numero: 'FAC-0031', statut: 'ENVOYEE' }], 'GET /api/factures/stats': STATS })
  mount()
  await u.click(await screen.findByRole('checkbox', { name: 'Sélectionner FAC-0031' }))
  await u.click(screen.getByRole('button', { name: 'Annuler par avoir (1)' }))
  await u.type(screen.getByLabelText('Motif commun (obligatoire)'), 'Erreur')
  await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Annuler' }))
  await u.click(screen.getByRole('button', { name: 'Annuler par avoir (1)' }))
  expect(screen.getByLabelText('Motif commun (obligatoire)')).toHaveValue('')
})
test('ticked drafts are issued oldest first and e-mailed; what fails is named', async () => {
  const u = userEvent.setup()
  const d = (id: number, date: string, client_id: number) => ({ ...FAC, id, numero: `BRO-${id}`, statut: 'BROUILLON', date_facture: date, client_id, client_name: `Client ${client_id}` })
  const calls = mockApi({
    'GET /api/factures': [d(31, '2026-12-05', 1), d(32, '2026-12-01', 2), d(33, '2026-12-03', 1)], 'GET /api/factures/stats': STATS,
    'GET /api/clients': [{ id: 1, nom: 'Client 1', email: 'a@x.tn' }, { id: 2, nom: 'Client 2', email: null }],
    'PUT /api/factures/31/statut': () => fail(409, 'période clôturée'), 'PUT /api/factures/32/statut': { numero: 'FAC-2026-050' }, 'PUT /api/factures/33/statut': { ok: true },
    'POST /api/factures/33/email': { ok: true },
  })
  mount()
  await screen.findByText('BRO-31')
  await u.click(screen.getByRole('checkbox', { name: 'Tout sélectionner' }))
  await u.click(screen.getByRole('button', { name: 'Émettre (3 brouillons)' }))
  await u.click(screen.getByRole('checkbox', { name: /Envoyer aussi chaque facture/ }))
  await u.click(screen.getByRole('button', { name: 'Oui, émettre' }))
  const note = await screen.findByText(/2 factures émises/)
  expect(note).toHaveTextContent(/1 e-mail/)
  expect(note).toHaveTextContent(/BRO-31 \(Client 1\) : période clôturée/)
  expect(note).toHaveTextContent(/Non envoyé par e-mail, FAC-2026-050 \(Client 2\) : pas d’adresse/)
  expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual([32, 33, 31].map((i) => `/api/factures/${i}/statut`))
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ to: 'a@x.tn' }])
})
