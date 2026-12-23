import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../test/mockApi'
import { AcomptesSection } from './AcomptesSection'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 't')
})
afterEach(() => vi.unstubAllGlobals())

test('lists the order’s down payments and where each was deducted', async () => {
  mockApi({
    'GET /api/factures/acomptes': [
      { id: 5, numero: 'FAC-2026-010', date_facture: '2026-11-02', statut: 'ENVOYEE', montant_ht: 300, montant_tva: 57, montant_ttc: 358, montant_paye: 0, deduit_sur: 'FAC-2026-020' },
      { id: 6, numero: 'PROV-000006', date_facture: '2026-11-20', statut: 'BROUILLON', montant_ht: 100, montant_tva: 19, montant_ttc: 120, montant_paye: 0, deduit_sur: null },
    ],
  })
  renderWithProviders(<AcomptesSection commandeId={3} montantHt={1000} />)
  expect(await screen.findByText('FAC-2026-010')).toBeInTheDocument()
  expect(screen.getByText('Déduit sur FAC-2026-020')).toBeInTheDocument()
  expect(screen.getByText('Brouillon : à émettre')).toBeInTheDocument()
})

test('creates a down-payment invoice from a percentage of the order', async () => {
  const calls = mockApi({ 'GET /api/factures/acomptes': [], 'POST /api/factures/acompte': { id: 42 } })
  renderWithProviders(<AcomptesSection commandeId={3} montantHt={1000} />)
  await userEvent.click(await screen.findByRole('button', { name: "Facture d'acompte" }))
  const pct = screen.getByLabelText('Pourcentage (%)')
  await userEvent.clear(pct)
  await userEvent.type(pct, '40')
  expect(screen.getByText(/Soit 400[,.]000/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Créer le brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ commande_id: 3, pourcentage: 40 })
})

test('refuses a percentage above 100', async () => {
  const calls = mockApi({ 'GET /api/factures/acomptes': [] })
  renderWithProviders(<AcomptesSection commandeId={3} montantHt={1000} />)
  await userEvent.click(await screen.findByRole('button', { name: "Facture d'acompte" }))
  const pct = screen.getByLabelText('Pourcentage (%)')
  await userEvent.clear(pct)
  await userEvent.type(pct, '120')
  await userEvent.click(screen.getByRole('button', { name: 'Créer le brouillon' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Montant ou pourcentage invalide')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})

test('a credited down payment no longer counts and is not announced as deductible', async () => {
  const row = { date_facture: '2026-11-02', statut: 'ENVOYEE', montant_ht: 300, montant_tva: 57, montant_ttc: 358, montant_paye: 0, deduit_sur: null }
  mockApi({ 'GET /api/factures/acomptes': [
    { ...row, id: 5, numero: 'FAC-1', statut: 'PAYEE', montant_avoir_ht: 300 },
    { ...row, id: 6, numero: 'FAC-2', montant_avoir_ht: 100 },
    { ...row, id: 7, numero: 'FAC-3', montant_avoir_ht: 0 },
  ] })
  renderWithProviders(<AcomptesSection commandeId={3} montantHt={1000} />)
  await screen.findByText('FAC-1')
  expect(screen.getByText('Annulé par avoir')).toBeInTheDocument()
  expect(screen.getByText(/À déduire sur la facture finale : 200[,.]000/)).toBeInTheDocument()
  expect(screen.getByText('À déduire sur la facture finale')).toBeInTheDocument()
  expect(screen.getByText(/Acomptes facturés : 500[,.]000/)).toBeInTheDocument()
})
