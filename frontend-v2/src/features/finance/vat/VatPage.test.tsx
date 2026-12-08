import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { VatPage } from './VatPage'

const decl = (month: number, c: number, d: number) => ({
  periode: { year: 2026, month, start: `2026-${String(month).padStart(2, '0')}-01`, end: `2026-${String(month).padStart(2, '0')}-28` },
  ventes: { base_ht: 1000, tva: c, nb: 2 }, achats: { base_ht: 400, tva: d, nb: 3 },
  tva_collectee: c, tva_deductible: d, tva_due: Math.round((c - d) * 1000) / 1000, credit_reportable: c - d < 0 ? Math.round((d - c) * 1000) / 1000 : 0,
  detail_ventes: [
    { numero: 'FAC-1', date_facture: `2026-${String(month).padStart(2, '0')}-05`, tiers: 'Client Alpha', montant_ht: 1000, montant_tva: c, montant_ttc: 1000 + c },
    { numero: 'AV-1', date_facture: `2026-${String(month).padStart(2, '0')}-09`, tiers: 'Client Alpha (avoir)', montant_ht: -50, montant_tva: -9.5, montant_ttc: -59.5 },
  ],
  detail_achats: [
    { numero: 'FA-9', date_facture: `2026-${String(month).padStart(2, '0')}-07`, tiers: 'Acier SA', montant_ht: 400, montant_tva: d, montant_ttc: 400 + d, source: 'FACTURE' },
    { numero: 'BR-3', date_facture: `2026-${String(month).padStart(2, '0')}-12`, tiers: 'Bronze SARL', montant_ht: 100, montant_tva: 19, montant_ttc: 119, source: 'RECEPTION' },
  ],
})
beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-15T10:00:00')) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test('loads the current month and shows backend figures', async () => {
  const calls = mockApi({ 'GET /api/tva/declaration': () => decl(11, 190, 76) })
  renderWithProviders(<VatPage />)
  expect(await screen.findByText('FAC-1')).toBeInTheDocument()
  expect(calls[0].url).toContain('year=2026')
  expect(calls[0].url).toContain('month=11')
  const col = screen.getByTestId('vat-collected')
  expect(col).toHaveTextContent(/190,000/)
  expect(screen.getByTestId('vat-deductible')).toHaveTextContent(/76,000/)
  expect(screen.getByTestId('vat-payable')).toHaveTextContent(/114,000/)
  expect(screen.getByText('Réception')).toBeInTheDocument()
  expect(screen.getByText('Avoir')).toBeInTheDocument()
})
test('a negative balance is shown as a carried-forward credit', async () => {
  mockApi({ 'GET /api/tva/declaration': () => ({ ...decl(11, 50, 120), tva_due: -70, credit_reportable: 70 }) })
  renderWithProviders(<VatPage />)
  await screen.findByText('FAC-1')
  const el = screen.getByTestId('vat-payable').parentElement!
  expect(el).toHaveTextContent('Crédit de TVA reportable')
  expect(el).toHaveTextContent(/70,000/)
})
test('quarter view sums the three months', async () => {
  const u = userEvent.setup({ advanceTimers: () => {} })
  const calls = mockApi({ 'GET /api/tva/declaration': (c: { url: string }) => { const m = Number(new URL(c.url, 'http://x').searchParams.get('month')); return decl(m, 100, 30) } })
  renderWithProviders(<VatPage />)
  await screen.findByText('FAC-1')
  await u.click(screen.getByLabelText('Type de période'))
  await u.click(await screen.findByRole('option', { name: 'Trimestrielle' }))
  await waitFor(() => expect(screen.getByTestId('vat-collected')).toHaveTextContent(/300,000/))
  expect(screen.getByTestId('vat-deductible')).toHaveTextContent(/90,000/)
  expect(screen.getByTestId('vat-payable')).toHaveTextContent(/210,000/)
  const months = calls.map((c) => new URL(c.url, 'http://x').searchParams.get('month'))
  expect(months).toEqual(expect.arrayContaining(['10', '11', '12']))
  expect(within(screen.getByTestId('vat-sales')).getAllByText('FAC-1')).toHaveLength(3)
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/tva/declaration': () => fail(403, 'Accès refusé') })
  renderWithProviders(<VatPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
