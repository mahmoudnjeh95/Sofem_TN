import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { mockApi, renderWithProviders, fail } from '../../test/mockApi'
import { DevisListPage } from './DevisListPage'

const DEVIS = [
  { id: 1, numero: 'DEV-0001', client_name: 'Delta Mécanique', date_devis: '2026-11-01', date_validite: '2026-12-01', montant_ht: 250, montant_ttc: 301.475, statut: 'ENVOYE' },
  { id: 2, numero: 'DEV-0002', client_name: 'Tunisie Câbles', date_devis: '2026-11-05', date_validite: '2026-12-05', montant_ht: 100, montant_ttc: 121.19, statut: 'ACCEPTE' },
]
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/quotes" element={<DevisListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/quotes')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('lists quotes with translated status badges and TND amounts', async () => {
  mockApi({ 'GET /api/devis': DEVIS })
  mount()
  expect(await screen.findByText('DEV-0001')).toBeInTheDocument()
  expect(screen.getByText('Envoyé')).toBeInTheDocument()
  expect(screen.getByText('Accepté')).toBeInTheDocument()
  expect(screen.getByText(/301[,.]475/)).toBeInTheDocument()
})
test('status filter is a dropdown with translated labels', async () => {
  const u = userEvent.setup()
  // Server mode: the status filter is sent to the API, which does the filtering.
  const byStatus = (field: string) => ({ url }: { url: string }) => { const s = new URL(url, 'http://x').searchParams.get('statut'); return s ? DEVIS.filter((r: any) => r[field] === s) : DEVIS }
  const calls = mockApi({ 'GET /api/devis': byStatus('statut') })
  mount()
  await screen.findByText('DEV-0001')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Accepté' }))
  await waitFor(() => expect(bodyRows().length).toBe(1))
  expect(calls.at(-1)!.url).toContain('statut=ACCEPTE')
  expect(within(bodyRows()[0]).getByText('DEV-0002')).toBeInTheDocument()
})
test('New quote and row click navigate', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis': DEVIS })
  mount()
  await screen.findByText('DEV-0001')
  await u.click(screen.getByRole('link', { name: 'Nouveau devis' }))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes/new')
})
test('row click opens the quote', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis': DEVIS })
  mount()
  await u.click(await screen.findByText('DEV-0002'))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes/2')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/devis': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('each row offers Duplicate (opens the form with ?from=) without opening the quote', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis': DEVIS })
  mount()
  await screen.findByText('DEV-0001')
  const link = screen.getByRole('link', { name: 'Dupliquer le devis DEV-0001' })
  expect(link).toHaveAttribute('href', '/sales/quotes/new?from=1')
  await u.click(link)
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes/new')
})
test('an accepted quote converts in one click from the list; others have no convert button', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis': DEVIS, 'POST /api/devis/2/convert': { id: 40, numero: 'CMD-0040' } })
  mount()
  await screen.findByText('DEV-0002')
  expect(screen.queryByRole('button', { name: /Convertir le devis DEV-0001/ })).toBeNull()
  await u.click(screen.getByRole('button', { name: 'Convertir le devis DEV-0002 en commande' }))
  expect(await screen.findByText('Commande CMD-0040 créée')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Voir la commande' })).toHaveAttribute('href', '/sales/orders/40')
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes')
})
test('bulk: ticked drafts are marked as sent, other statuses are left alone', async () => {
  const u = userEvent.setup()
  const rows = [{ ...DEVIS[0], id: 1, statut: 'BROUILLON' }, { ...DEVIS[0], id: 3, numero: 'DEV-0003', statut: 'BROUILLON' }, DEVIS[1]]
  const calls = mockApi({ 'GET /api/devis': rows, 'PUT /api/devis/1/statut': {}, 'PUT /api/devis/3/statut': () => fail(409, 'Devis verrouillé') })
  mount()
  await screen.findByText('DEV-0001')
  await u.click(screen.getByRole('checkbox', { name: 'Sélectionner DEV-0001' }))
  await u.click(screen.getByRole('checkbox', { name: 'Sélectionner DEV-0003' }))
  await u.click(screen.getByRole('checkbox', { name: 'Sélectionner DEV-0002' }))
  expect(screen.getByText(/^3 sélectionné/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Marquer comme envoyés \(2 brouillon/ })).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: /Marquer comme envoyés/ }))
  // Styled confirmation first: nothing is sent until it is accepted, and Esc cancels.
  const dlg = await screen.findByRole('dialog', { name: 'Marquer comme envoyés ?' })
  expect(dlg).toHaveTextContent('2 devis')
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  await u.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  await u.click(screen.getByRole('button', { name: /Marquer comme envoyés/ }))
  await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Marquer 2 devis' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/1 traité.*1 refusé.*Devis verrouillé/)
  expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual(['/api/devis/1/statut', '/api/devis/3/statut'])
  expect(screen.queryByRole('toolbar')).toBeNull()   // selection cleared
  expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes')   // ticking never opened a row
})

test('bulk: each ticked draft is sent with the version of its row, so a concurrent change is reported, not overwritten', async () => {
  const u = userEvent.setup()
  const rows = [{ ...DEVIS[0], id: 1, statut: 'BROUILLON', version: 4 }, { ...DEVIS[0], id: 3, numero: 'DEV-0003', statut: 'BROUILLON', version: 9 }]
  const calls = mockApi({ 'GET /api/devis': rows, 'PUT /api/devis/1/statut': {}, 'PUT /api/devis/3/statut': {} })
  mount()
  await screen.findByText('DEV-0001')
  await u.click(screen.getByRole('checkbox', { name: 'Sélectionner DEV-0001' }))
  await u.click(screen.getByRole('checkbox', { name: 'Sélectionner DEV-0003' }))
  await u.click(screen.getByRole('button', { name: /Marquer comme envoyés/ }))
  await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Marquer 2 devis' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2))
  const put = (id: number) => calls.find((c) => c.method === 'PUT' && c.path === `/api/devis/${id}/statut`)!
  expect(put(1).headers['If-Match']).toBe('"4"')
  expect(put(3).headers['If-Match']).toBe('"9"')
})
