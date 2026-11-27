import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { BL_OF, BL_STOCK } from './blFixtures'
import { BLDetailPage } from './BLDetailPage'

const mount = (id = 10) => renderWithProviders(<Routes><Route path="/sales/delivery/:id" element={<BLDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes>, `/sales/delivery/${id}`)
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN') })
afterEach(() => vi.unstubAllGlobals())

test('shows a stock delivery note with lines, totals and links', async () => {
  mockApi({ 'GET /api/bl/10/detail': BL_STOCK })
  mount()
  expect(await screen.findByRole('heading', { name: /BL-0010/ })).toBeInTheDocument()
  expect(screen.getByText('Axe transmission Ø120')).toBeInTheDocument()
  expect(screen.getByText('Brouillon')).toBeInTheDocument()
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/301[,.]475/)
  expect(screen.getByText('CMD-0040')).toBeInTheDocument()
})
test('a draft is delivered with one click and the user is told stock moved', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/bl/10/detail': BL_STOCK, 'POST /api/bl/10/valider': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Valider la livraison' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Livraison validée')
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({})
})
test('a credit-limit refusal is shown and an admin can force the delivery', async () => {
  const u = userEvent.setup()
  let n = 0
  const calls = mockApi({ 'GET /api/bl/10/detail': BL_STOCK, 'POST /api/bl/10/valider': () => (++n === 1 ? fail(409, 'Plafond de crédit dépassé : 5 200 > 5 000') : { ok: true }) })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Valider la livraison' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Plafond de crédit dépassé')
  await u.click(screen.getByRole('button', { name: 'Livrer malgré le plafond de crédit' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2))
  expect(calls.filter((c) => c.method === 'POST')[1].body).toEqual({ forcer: true })
})
test('the force option is not offered to roles that cannot use it', async () => {
  const u = userEvent.setup()
  localStorage.setItem('role', 'WAREHOUSE_MANAGER')
  mockApi({ 'GET /api/bl/10/detail': BL_STOCK, 'POST /api/bl/10/valider': () => fail(409, 'Plafond de crédit dépassé') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Valider la livraison' }))
  await screen.findByRole('alert')
  expect(screen.queryByRole('button', { name: 'Livrer malgré le plafond de crédit' })).toBeNull()
})
test('a delivered note offers no delivery button but shows its margin', async () => {
  mockApi({ 'GET /api/bl/10/detail': { ...BL_STOCK, statut: 'LIVRE', marge: 40.5 } })
  mount()
  await screen.findByRole('heading', { name: /BL-0010/ })
  expect(screen.queryByRole('button', { name: 'Valider la livraison' })).toBeNull()
  expect(screen.getByText(/40[,.]500/)).toBeInTheDocument()
})
test('cancelling needs a reason and sends it', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/bl/10/detail': BL_STOCK, 'POST /api/bl/10/annuler-stock': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler le BL' }))
  await u.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le motif d’annulation.')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(screen.getByLabelText('Motif d’annulation (obligatoire)'), 'erreur de client')
  await u.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ reason: 'erreur de client' }))
})
test('a production delivery note is read-only here and points to the legacy flow', async () => {
  mockApi({ 'GET /api/bl/11/detail': BL_OF })
  mount(11)
  expect(await screen.findByRole('heading', { name: /BL-0011/ })).toBeInTheDocument()
  expect(screen.getByText('OF-0007')).toBeInTheDocument()
  expect(screen.getByText(/BL de production/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Valider la livraison' })).toBeNull()
})
test('PDF with prices uses the stock endpoint and an Authorization header', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T0K')
  const calls = mockApi({ 'GET /api/bl/10/detail': BL_STOCK, 'GET /api/bl/10/pdf-stock': new Response(new Blob(['%PDF'])) })
  const win = { location: { href: '' }, close: vi.fn(), document: { write: vi.fn() } }
  const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
  URL.createObjectURL = vi.fn(() => 'blob:bl')
  mount()
  await u.click(await screen.findByRole('button', { name: 'PDF avec prix' }))
  await waitFor(() => expect(win.location.href).toBe('blob:bl'))
  expect(calls.find((c) => c.path === '/api/bl/10/pdf-stock')!.url).toContain('avec_prix=1')
  open.mockRestore()
})
test('a missing note says so with a way back', async () => {
  mockApi({ 'GET /api/bl/10/detail': () => fail(404, 'BL introuvable') })
  mount()
  expect(await screen.findByText('Bon de livraison introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux bons de livraison' })).toHaveAttribute('href', '/sales/delivery')
})
