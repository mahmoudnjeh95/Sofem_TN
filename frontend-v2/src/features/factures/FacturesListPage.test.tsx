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
