import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { DeliverAndInvoiceButton } from './DeliverAndInvoiceButton'
import { deliverThenInvoiceTarget } from './deliverInvoice'

beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE') })
afterEach(() => vi.unstubAllGlobals())
const order = (bls: { id: number; numero: string; statut: string }[] = []) => ({ id: 40, client_id: 5, bons_livraison: bls })

test('no draft BL: creates it from the order, delivers it, targets the invoice form for that BL — and creates no invoice', async () => {
  const calls = mockApi({ 'GET /api/commandes-client/40': order(), 'POST /api/bl/from-commande/40': { id: 77, numero: 'BL-0077' }, 'POST /api/bl/77/valider': { ok: true } })
  expect(await deliverThenInvoiceTarget(40)).toBe('/sales/invoices/new?client=5&bl=77')
  expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/commandes-client/40', 'POST /api/bl/from-commande/40', 'POST /api/bl/77/valider'])
  expect(calls.some((c) => c.path.startsWith('/api/factures'))).toBe(false)
})
test('an existing single draft BL is reused (no second BL is made)', async () => {
  const calls = mockApi({ 'GET /api/commandes-client/40': order([{ id: 70, numero: 'BL-0070', statut: 'DRAFT' }, { id: 60, numero: 'BL-0060', statut: 'LIVRE' }]), 'POST /api/bl/70/valider': {} })
  expect(await deliverThenInvoiceTarget(40)).toContain('bl=70')
  expect(calls.some((c) => c.path.includes('from-commande'))).toBe(false)
})
test('two draft BLs: refused, nothing delivered', async () => {
  const calls = mockApi({ 'GET /api/commandes-client/40': order([{ id: 1, numero: 'A', statut: 'DRAFT' }, { id: 2, numero: 'B', statut: 'DRAFT' }]) })
  await expect(deliverThenInvoiceTarget(40)).rejects.toThrow(/Plusieurs BL brouillon/)
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
})
test('delivery refused (credit limit): stops with the BL left as a draft, no invoice step', async () => {
  mockApi({ 'GET /api/commandes-client/40': order(), 'POST /api/bl/from-commande/40': { id: 77, numero: 'BL-0077' }, 'POST /api/bl/77/valider': () => fail(409, 'Plafond de crédit dépassé') })
  await expect(deliverThenInvoiceTarget(40)).rejects.toMatchObject({ message: 'Plafond de crédit dépassé', blId: 77, blNumero: 'BL-0077' })
})

const Where = () => <span data-testid="loc">{useLocation().pathname + useLocation().search}</span>
test('button asks first, then delivers and opens the prefilled invoice form', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/commandes-client/40': order(), 'POST /api/bl/from-commande/40': { id: 77, numero: 'BL-0077' }, 'POST /api/bl/77/valider': {} })
  renderWithProviders(<><Routes><Route path="/" element={<DeliverAndInvoiceButton commandeId={40} numero="CMD-0040" onError={() => {}} />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>)
  await u.click(screen.getByRole('button', { name: 'Livrer et facturer CMD-0040' }))
  expect(calls).toHaveLength(0)
  await u.click(screen.getByRole('button', { name: 'Oui, livrer' }))
  expect(await screen.findByText('ailleurs')).toBeInTheDocument()
  expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices/new?client=5&bl=77')
})
test('the failure message names the draft BL left behind', async () => {
  const u = userEvent.setup()
  const onError = vi.fn()
  mockApi({ 'GET /api/commandes-client/40': order(), 'POST /api/bl/from-commande/40': { id: 77, numero: 'BL-0077' }, 'POST /api/bl/77/valider': () => fail(409, 'Stock insuffisant') })
  renderWithProviders(<DeliverAndInvoiceButton commandeId={40} numero="CMD-0040" onError={onError} />)
  await u.click(screen.getByRole('button', { name: /Livrer et facturer/ }))
  await u.click(screen.getByRole('button', { name: 'Oui, livrer' }))
  await vi.waitFor(() => expect(onError).toHaveBeenCalled())
  expect(onError.mock.calls[0][0]).toMatch(/BL-0077.*Stock insuffisant/)
  expect(onError.mock.calls[0][1]).toBe(77)
})
