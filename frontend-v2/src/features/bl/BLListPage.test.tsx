import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { BL_LIST } from './blFixtures'
import { BLListPage } from './BLListPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/delivery" element={<BLListPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/delivery')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('lists stock sales and production deliveries with kind and status', async () => {
  mockApi({ 'GET /api/bl': BL_LIST })
  mount()
  expect(await screen.findByText('BL-0010')).toBeInTheDocument()
  expect(screen.getByText('BL-0011')).toBeInTheDocument()
  expect(screen.getByText('Vente depuis stock')).toBeInTheDocument()
  expect(screen.getByText('Production')).toBeInTheDocument()
  expect(screen.getByText('Brouillon')).toBeInTheDocument()
  expect(screen.getByText('Livré')).toBeInTheDocument()
})
test('status filter is a translated dropdown', async () => {
  const u = userEvent.setup()
  // Server mode: the status filter is sent to the API, which does the filtering.
  const byStatus = (field: string) => ({ url }: { url: string }) => { const s = new URL(url, 'http://x').searchParams.get('statut'); return s ? BL_LIST.filter((r: any) => r[field] === s) : BL_LIST }
  const calls = mockApi({ 'GET /api/bl': byStatus('statut') })
  mount()
  await screen.findByText('BL-0010')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Livré' }))
  await waitFor(() => expect(bodyRows()).toHaveLength(1))
  expect(calls.at(-1)!.url).toContain('statut=LIVRE')
})
test('row click opens the note, New leads to the form', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/bl': BL_LIST })
  mount()
  await u.click(await screen.findByText('BL-0011'))
  expect(screen.getByTestId('loc').textContent).toBe('/sales/delivery/11')
})
test('the new button is a link to the form', async () => {
  mockApi({ 'GET /api/bl': BL_LIST })
  mount()
  await screen.findByText('BL-0010')
  expect(screen.getByRole('link', { name: 'Nouveau bon de livraison' })).toHaveAttribute('href', '/sales/delivery/new')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/bl': () => fail(403, 'Accès refusé') })
  mount()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

// ── bulk actions ──
const previewPdf = vi.fn(async (..._a: unknown[]) => undefined)
vi.mock('../../lib/pdfViewer', () => ({ previewPdf: (...a: unknown[]) => previewPdf(...a) }))
const BULK = [
  { ...BL_LIST[0], id: 10, numero: 'BL-0010', statut: 'DRAFT' },
  { ...BL_LIST[0], id: 12, numero: 'BL-0012', statut: 'DRAFT' },
  { ...BL_LIST[0], id: 13, numero: 'BL-0013', statut: 'LIVRE' },
  BL_LIST[1],
]
const tick = async (u: ReturnType<typeof userEvent.setup>, ...nums: string[]) => { for (const n of nums) await u.click(await screen.findByRole('checkbox', { name: `Sélectionner ${n}` })) }

test('bulk deliver: only draft stock notes are sent, each refusal is named', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'MANAGER')
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/bl': BULK, 'POST /api/bl/10/valider': {}, 'POST /api/bl/12/valider': () => fail(409, 'Plafond de crédit dépassé') })
  mount()
  await tick(u, 'BL-0010', 'BL-0012', 'BL-0013', 'BL-0011')
  expect(screen.getByRole('button', { name: /Marquer comme livrés \(2 brouillon/ })).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: /Marquer comme livrés/ }))
  const dlg = await screen.findByRole('dialog', { name: 'Marquer comme livrés ?' })
  expect(dlg).toHaveTextContent(/2 bons de livraison.*Le stock sort/)
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  await u.click(within(dlg).getByRole('button', { name: 'Livrer 2 BL' }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/1 traité.*3 refusé/)
  expect(alert).toHaveTextContent('BL-0012 : Plafond de crédit dépassé')
  expect(alert).toHaveTextContent('BL-0013 : pas un BL de stock en brouillon')
  expect(alert).toHaveTextContent('BL-0011 : pas un BL de stock en brouillon')
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/api/bl/10/valider', '/api/bl/12/valider'])
})
test('bulk cancel asks first, then cancels drafts only', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/bl': BULK, 'POST /api/bl/10/annuler-stock': {} })
  mount()
  await tick(u, 'BL-0010', 'BL-0013')
  await u.click(screen.getByRole('button', { name: /Annuler les BL brouillons \(1\)/ }))
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  await u.click(screen.getByRole('button', { name: 'Oui, annuler' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('BL-0013 : pas un BL de stock en brouillon')
  const posts = calls.filter((c) => c.method === 'POST')
  expect(posts.map((c) => c.path)).toEqual(['/api/bl/10/annuler-stock'])
  expect(posts[0].body.reason).toBeTruthy()
})
test('roles that cannot cancel never see the cancel action; everyone can print', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'WAREHOUSE_MANAGER')
  const u = userEvent.setup()
  mockApi({ 'GET /api/bl': BULK })
  mount()
  await tick(u, 'BL-0010', 'BL-0013')
  expect(screen.queryByRole('button', { name: /Annuler les BL/ })).toBeNull()
  expect(screen.getByRole('button', { name: /Marquer comme livrés/ })).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: /Imprimer la sélection \(2\)/ }))
  expect((previewPdf.mock.calls[0] as [string, { body: unknown }])[1].body).toEqual({ items: [{ kind: 'bl', id: 10 }, { kind: 'bl', id: 13 }] })
})
