import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { OF_LIST } from './ofFixtures'
import { OFListPage } from './OFListPage'

beforeEach(() => { localStorage.clear(); vi.spyOn(window, 'confirm').mockReturnValue(true); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-28T09:00:00')) })
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals() })
const page = () => renderWithProviders(<Routes><Route path="/" element={<OFListPage />} /><Route path="/production/work-orders/:id" element={<div>detail-page</div>} /><Route path="/production/work-orders/new" element={<div>new-page</div>} /></Routes>)

test('lists work orders with translated status and priority, and operation progress', async () => {
  mockApi({ 'GET /api/of': OF_LIST })
  page()
  expect(await screen.findByText('OF-2026-0007')).toBeInTheDocument()
  expect(screen.getByText('Brouillon')).toBeInTheDocument()
  expect(screen.getByText('Terminé')).toBeInTheDocument()
  expect(screen.getByText('1/2')).toBeInTheDocument()
})
test('an open order past its due date is flagged late; a completed one is not', async () => {
  mockApi({ 'GET /api/of': OF_LIST })
  page()
  await screen.findByText('OF-2026-0007')
  expect(within(screen.getByText('OF-2026-0007').closest('tr')!).getByText(/j de retard/)).toBeInTheDocument()
  expect(within(screen.getByText('OF-2026-0009').closest('tr')!).queryByText(/j de retard/)).toBeNull()
  expect(within(screen.getByText('OF-2026-0008').closest('tr')!).queryByText(/j de retard/)).toBeNull()
  expect(screen.getByTestId('kpi-late')).toHaveTextContent('1')
  expect(screen.getByTestId('kpi-urgent')).toHaveTextContent('1')
  expect(screen.getByTestId('kpi-running')).toHaveTextContent('1')
})
test('a row opens the work order; "new" opens the form', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/of': OF_LIST })
  page()
  await u.click(await screen.findByText('OF-2026-0008'))
  expect(await screen.findByText('detail-page')).toBeInTheDocument()
})
test('the new button goes to the form', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/of': OF_LIST })
  page()
  await screen.findByText('OF-2026-0007')
  await u.click(screen.getByRole('button', { name: 'Nouvel ordre de fabrication' }))
  expect(await screen.findByText('new-page')).toBeInTheDocument()
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/of': () => fail(403, 'Accès refusé') })
  page()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('a late order shows how many days late', async () => {
  mockApi({ 'GET /api/of': OF_LIST })
  page()
  await screen.findByText('OF-2026-0007')
  expect(within(screen.getByText('OF-2026-0007').closest('tr')!).getByText(/^\d+ j de retard$/)).toBeInTheDocument()
})
test('ticked draft orders are approved together', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const calls = mockApi({ 'GET /api/of': OF_LIST, [`PUT /api/of/${OF_LIST.find((o) => o.statut === 'DRAFT')!.id}`]: { ok: true } })
  const draft = (OF_LIST as { id: number; numero: string; statut: string }[]).find((o) => o.statut === 'DRAFT')!
  const u = userEvent.setup()
  page()
  const box = await screen.findByRole('checkbox', { name: new RegExp(draft.numero) })
  await u.click(box)
  await u.click(screen.getByRole('button', { name: /Approuver la sélection \(1\)/ }))
  expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: `/api/of/${draft.id}`, body: { statut: 'APPROVED' } })
})

test('each order not started shows whether its materials are there, and what is short', async () => {
  const id = OF_LIST.find((o) => o.numero === 'OF-2026-0007')!.id
  mockApi({ 'GET /api/of': OF_LIST, 'GET /api/of/matieres-pretes': [{ of_id: id, etat: 'MANQUE', manques: [{ materiau_nom: 'Tôle 2 mm', manque: 12.5, unite: 'kg', attendu: false }] }] })
  page()
  await screen.findByText('OF-2026-0007')
  const badge = await within(screen.getByText('OF-2026-0007').closest('tr')!).findByText('Manque')
  expect(badge).toHaveAttribute('title', 'Tôle 2 mm : il manque 12,5 kg')
})
