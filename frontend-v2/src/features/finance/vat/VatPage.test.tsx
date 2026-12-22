import { screen, waitFor } from '@testing-library/react'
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
beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-15T10:00:00')) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test('opens on the month to file (the last finished one) and shows backend figures', async () => {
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
test('the monthly return lists VAT by rate, the taxes to pay and files the month', async () => {
  const u = userEvent.setup({ advanceTimers: () => {} })
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const full = {
    ...decl(11, 190, 76), tva_a_payer: 114, credit_anterieur: 0, credit_anterieur_source: 'AUCUNE', tva_retenue_source_subie: 0,
    ventes_par_taux: [{ categorie: 'TAXABLE', taux: 19, base: 1000, tva: 190 }, { categorie: 'EXPORT', taux: 0, base: 500, tva: 0 }],
    lignes: [{ code: 'TVA', libelle: 'TVA à payer', montant: 114 }, { code: 'FODEC', libelle: 'FODEC', montant: 10 }, { code: 'TIMBRE', libelle: 'Timbre', montant: 2 }],
    total_a_payer: 126, receptions_non_facturees: { nb: 1, base_ht: 100 }, depot: null,
  }
  const calls = mockApi({ 'GET /api/tva/declaration': () => full, 'POST /api/tva/declaration/2026-11/deposer': { ok: true } })
  renderWithProviders(<VatPage />)
  await screen.findByText('FAC-1')
  expect(screen.getByText('Ventes taxables à 19 %')).toBeInTheDocument()
  expect(screen.getByText('Exportations')).toBeInTheDocument()
  expect(screen.getByTestId('vat-total')).toHaveTextContent(/126,000/)
  expect(screen.getByTestId('vat-pending')).toHaveTextContent(/pas déductible/)
  expect(screen.getByTestId('vat-status')).toHaveTextContent(/Non déposée/)
  await u.click(screen.getByRole('button', { name: 'Marquer déposée' }))
  await u.type(screen.getByLabelText('N° de quittance'), 'Q-123')
  await u.click(screen.getByRole('button', { name: 'Oui, marquer déposée' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ reference: 'Q-123' })
})
test('a filed month shows its receipt and warns when documents changed since', async () => {
  mockApi({ 'GET /api/tva/declaration': () => ({ ...decl(11, 190, 76), total_a_payer: 130,
    depot: { periode: '2026-11', statut: 'DEPOSEE', date_depot: '2026-12-20', reference: 'Q-9', total_a_payer: 126, credit_a_reporter: 0, ecart_total: 4, ecart_credit: 0 } }) })
  renderWithProviders(<VatPage />)
  await screen.findByText('FAC-1')
  expect(screen.getByTestId('vat-status')).toHaveTextContent(/Q-9/)
  expect(screen.getByRole('alert')).toHaveTextContent(/ont changé depuis le dépôt/)
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/tva/declaration': () => fail(403, 'Accès refusé') })
  renderWithProviders(<VatPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
