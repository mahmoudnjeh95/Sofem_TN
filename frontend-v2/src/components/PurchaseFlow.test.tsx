import { screen } from '@testing-library/react'
import { mockApi, renderWithProviders } from '../test/mockApi'
import { PurchaseFlow } from './DocFlow'

const CHAIN = {
  das: [{ id: 2, numero: 'DA-2026-002', statut: 'APPROUVEE' }],
  dps: [],
  bcs: [{ id: 14, numero: 'BC-2026-014', statut: 'RECU' }],
  brs: [{ id: 30, numero: 'BR-2026-030', statut: 'COMPLET' }, { id: 31, numero: 'BR-2026-031', statut: 'ANNULE' }],
  fas: [{ id: 50, numero: 'FA-2026-050', statut: 'PAYEE' }],
  paye: true,
}
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't') })

test('shows the purchasing flow from the request to the payment and marks this document', async () => {
  localStorage.setItem('role', 'WAREHOUSE_MANAGER')
  mockApi({ 'GET /api/document-chain/achat/bc/14': CHAIN })
  renderWithProviders(<PurchaseFlow kind="bc" id={14} />)
  expect(await screen.findByRole('link', { name: 'BR-2026-030' })).toHaveAttribute('href', '/purchasing/receipts/30')
  expect(screen.getByRole('link', { name: 'FA-2026-050' })).toHaveAttribute('href', '/purchasing/invoices/50')
  // Purchase requests have no page of their own: plain text, no link.
  expect(screen.getByText('DA-2026-002').tagName).toBe('SPAN')
  expect(screen.queryByRole('link', { name: 'DA-2026-002' })).toBeNull()
  expect(screen.getByText('BC-2026-014').closest('li')).toHaveAttribute('aria-current', 'step')
  expect(screen.getByText('Soldée')).toBeInTheDocument()
})
test('roles that cannot read purchasing documents neither ask nor see the bar', () => {
  localStorage.setItem('role', 'OPERATOR')
  const calls = mockApi({ 'GET /api/document-chain/achat/fa/50': CHAIN })
  const { container } = renderWithProviders(<PurchaseFlow kind="fa" id={50} />)
  expect(container).toBeEmptyDOMElement()
  expect(calls.length).toBe(0)
})
test('an unexpected answer shows no bar instead of breaking the page', async () => {
  localStorage.setItem('role', 'ADMIN')
  mockApi({ 'GET /api/document-chain/achat/bc/14': [], 'GET /api/document-chain/bc/14': { bcs: [] } })
  const { container } = renderWithProviders(<PurchaseFlow kind="bc" id={14} />)
  await new Promise((r) => setTimeout(r, 50))
  expect(container).toBeEmptyDOMElement()
})
