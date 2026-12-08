import { screen } from '@testing-library/react'
import { mockApi, renderWithProviders } from '../test/mockApi'
import { DocFlow } from './DocFlow'

const CHAIN = {
  devis: { id: 1, numero: 'DEV-2026-001', statut: 'CONVERTI' },
  commande: { id: 4, numero: 'CMD-2026-004', statut: 'LIVREE' },
  bls: [{ id: 7, numero: 'BL-2026-007', statut: 'LIVRE' }],
  factures: [{ id: 9, numero: 'FAC-2026-009', statut: 'PARTIELLE' }],
  paye: false,
}
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't') })

test('shows each step of the sales flow, links the other documents and marks this one', async () => {
  localStorage.setItem('role', 'FINANCE')
  const calls = mockApi({ 'GET /api/document-chain/facture/9': CHAIN })
  renderWithProviders(<DocFlow kind="facture" id={9} />)
  expect(await screen.findByRole('link', { name: 'DEV-2026-001' })).toHaveAttribute('href', '/sales/quotes/1')
  expect(screen.getByRole('link', { name: 'CMD-2026-004' })).toHaveAttribute('href', '/sales/orders/4')
  expect(screen.getByRole('link', { name: 'BL-2026-007' })).toHaveAttribute('href', '/sales/delivery/7')
  expect(screen.queryByRole('link', { name: 'FAC-2026-009' })).toBeNull()
  expect(screen.getByText('FAC-2026-009').closest('li')).toHaveAttribute('aria-current', 'step')
  expect(calls.length).toBe(1)
})
test('roles that cannot read sales documents neither ask nor see the bar', () => {
  localStorage.setItem('role', 'CHEF_ATELIER')
  const calls = mockApi({ 'GET /api/document-chain/bl/7': CHAIN })
  const { container } = renderWithProviders(<DocFlow kind="bl" id={7} />)
  expect(container).toBeEmptyDOMElement()
  expect(calls.length).toBe(0)
})
