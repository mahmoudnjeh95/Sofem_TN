import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { FixedAssetsPage, type Immo } from './FixedAssetsPage'

const A: Immo = {
  id: 1, code: 'IMM-2025-0001', designation: 'Plieuse hydraulique', categorie: 'MATERIEL_INDUSTRIEL', compte_comptable: '223', compte_amortissement: '2823',
  date_acquisition: '2025-07-01', date_mise_service: '2025-07-01', valeur_ht: 12000, montant_tva: 2280, tva_deductible: true, taux_amortissement: 10,
  valeur_residuelle: 0, statut: 'EN_SERVICE', cout: 12000, cumul: 1793.425, vnc: 10206.575, dotation_annee: 1200,
}
const LIST = { au: '2026-12-08', immobilisations: [A], totaux: { cout: 12000, cumul: 1793.425, vnc: 10206.575, dotation_annee: 1200 } }
const CATS = [{ code: 'MATERIEL_INDUSTRIEL', compte: '223', taux: 10 }, { code: 'INFORMATIQUE', compte: '228', taux: 33.33 }]
const DETAIL = { ...A, plan: [{ annee: 2025, base: 12000, dotation: 604.932, cumul: 604.932, vnc: 11395.068 }, { annee: 2026, base: 12000, dotation: 1200, cumul: 1804.932, vnc: 10195.068 }] }

function setup(role = 'ADMIN', routes: Record<string, unknown> = {}) {
  localStorage.setItem('token', 't'); localStorage.setItem('role', role)
  const calls = mockApi({
    'GET /api/immobilisations': LIST,
    'GET /api/immobilisations/categories': CATS,
    'GET /api/immobilisations/1': DETAIL,
    'GET /api/immobilisations/tableau': { annee: 2026, lignes: [{ compte: '223', brut_debut: 12000, acquisitions: 0, sorties: 0, brut_fin: 12000, amort_debut: 604.932, dotations: 1200, amort_sorties: 0, amort_fin: 1804.932, vnc_fin: 10195.068 }], totaux: { brut_debut: 12000, acquisitions: 0, sorties: 0, brut_fin: 12000, amort_debut: 604.932, dotations: 1200, amort_sorties: 0, amort_fin: 1804.932, vnc_fin: 10195.068 } },
    ...routes,
  })
  renderWithProviders(<FixedAssetsPage />)
  return calls
}
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('register with totals; a row opens the depreciation schedule', async () => {
  const u = userEvent.setup()
  setup()
  expect(await screen.findByText('Plieuse hydraulique')).toBeInTheDocument()
  expect(screen.getByTestId('fa-totals')).toHaveTextContent(/10\s?206,575/)
  await u.click(screen.getByText('Plieuse hydraulique'))
  const plan = await screen.findByTestId('fa-plan')
  expect(within(plan).getByText('2025')).toBeInTheDocument()
  expect(within(plan).getAllByText(/604,932/)).toHaveLength(2)
  expect(screen.getByText('223 / 2823')).toBeInTheDocument()
})

test('a new asset is sent with the category defaults left to the server', async () => {
  const u = userEvent.setup()
  const calls = setup('ADMIN', { 'POST /api/immobilisations': { id: 2, code: 'IMM-2026-0001' } })
  await u.click(await screen.findByRole('button', { name: 'Nouvelle immobilisation' }))
  await u.type(await screen.findByLabelText('Désignation'), 'Serveur')
  await u.type(screen.getByLabelText("Valeur d'acquisition HT"), '3000')
  await u.type(screen.getByLabelText('TVA'), '570')
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByText('Immobilisation IMM-2026-0001 enregistrée.')).toBeInTheDocument()
  const body = calls.find((c) => c.method === 'POST')!.body
  expect(body).toMatchObject({ designation: 'Serveur', categorie: 'MATERIEL_INDUSTRIEL', compte_comptable: null, valeur_ht: 3000, montant_tva: 570, tva_deductible: true, taux_amortissement: null })
})

test('selling an asset sends the price and date; a refusal is shown', async () => {
  const u = userEvent.setup()
  const calls = setup('MANAGER', { 'POST /api/immobilisations/1/sortie': () => fail(409, 'La période est clôturée') })
  await u.click(await screen.findByText('Plieuse hydraulique'))
  await u.click(await screen.findByRole('button', { name: 'Céder' }))
  await u.type(screen.getByLabelText('Prix de cession HT'), '11000')
  await u.click(screen.getByRole('button', { name: 'Confirmer' }))
  expect(await screen.findByText('La période est clôturée')).toBeInTheDocument()
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ type: 'CESSION', prix_cession: 11000 }))
})

test('finance staff see the register and the annual table but cannot add or dispose', async () => {
  const u = userEvent.setup()
  setup('FINANCE')
  await screen.findByText('Plieuse hydraulique')
  expect(screen.queryByRole('button', { name: 'Nouvelle immobilisation' })).not.toBeInTheDocument()
  await u.click(screen.getByRole('tab', { name: 'Tableau annuel' }))
  expect(await screen.findByTestId('fa-tableau')).toHaveTextContent(/1\s?804,932/)
})
