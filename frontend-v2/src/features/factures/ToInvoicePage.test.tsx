import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { ToInvoicePage } from './ToInvoicePage'

const ROWS = [
  { cle: 'BL-5', type: 'BL', id: 5, client_id: 5, client_nom: 'Delta', bl_ids: [10, 11], documents: ['BL-0010', 'BL-0011'], depuis: '2026-11-01', montant_ht: 250, blocage: null },
  { cle: 'COMMANDE-7', type: 'COMMANDE', id: 7, client_id: 6, client_nom: 'Tunisie Câbles', bl_ids: [], documents: ['CMD-0007', 'OF-0001'], depuis: '2026-11-20', montant_ht: 1000, blocage: null },
  { cle: 'OF-9', type: 'OF', id: 9, client_id: 6, client_nom: 'Atlas', bl_ids: [], documents: ['OF-0009'], depuis: null, montant_ht: 0, blocage: "OF-0009 n'a pas de prix de vente" },
]
const Where = () => { const l = useLocation(); return <span data-testid="loc">{l.pathname + l.search}</span> }
const mount = () => renderWithProviders(<><Routes><Route path="/sales/to-invoice" element={<ToInvoicePage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/to-invoice')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('ticking every row creates one draft each, after confirmation, and names what was refused', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/factures/a-facturer': ROWS, 'POST /api/factures/from-bls': { id: 30 },
    'POST /api/factures/from-commande/7': () => fail(409, 'Période clôturée'),
  })
  mount()
  await screen.findByText('Delta')
  expect(screen.getByRole('checkbox', { name: /Atlas/ })).toBeDisabled() // no price: opened by hand
  await u.click(screen.getByRole('checkbox', { name: 'Tout sélectionner' }))
  await u.click(screen.getByRole('button', { name: 'Créer les brouillons (2)' }))
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.click(await screen.findByRole('button', { name: 'Créer les brouillons (2)' }))
  expect(await screen.findByText(/1 brouillon créé/)).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Tunisie Câbles (CMD-0007) : Période clôturée')
  expect(screen.getByRole('link', { name: 'Voir les brouillons' })).toHaveAttribute('href', expect.stringContaining('statut=BROUILLON'))
  expect(calls.find((c) => c.path === '/api/factures/from-bls')!.body).toEqual({ bl_ids: [10, 11] })
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2)
  await waitFor(() => expect(calls.filter((c) => c.path === '/api/factures/a-facturer').length).toBeGreaterThan(1))
})
test.each([['Delta', '/sales/invoices/new?client=5'], ['Tunisie Câbles', '/sales/orders/7'], ['Atlas', '/sales/invoices/new?of=9']])('a click on %s opens its preparation', async (name, url) => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures/a-facturer': ROWS })
  mount()
  await u.click(await screen.findByText(name))
  expect(screen.getByTestId('loc')).toHaveTextContent(url)
})
test('nothing left to invoice', async () => {
  mockApi({ 'GET /api/factures/a-facturer': [] })
  mount()
  expect(await screen.findByText('Tout est facturé.')).toBeInTheDocument()
})
