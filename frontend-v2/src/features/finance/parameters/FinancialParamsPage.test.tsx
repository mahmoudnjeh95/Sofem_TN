import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { FinancialParamsPage } from './FinancialParamsPage'

const SCALE = '[[5000,0],[10000,15],[20000,25],[30000,30],[40000,33],[50000,36],[70000,38],[null,40]]'
const p = (x: Record<string, unknown>) => ({
  valeurs_enum: [], min: '0', max: '100', source_legale: null, aide: null, date_effet_requise: true, systeme: false, editable: true, defaut: '',
  date_effet: '2025-01-01', source: null, par_defaut: false, a_confirmer: false, prochaine: null, unite: '%', type: 'POURCENT', ...x,
})
const LIST = {
  date: '2026-12-18',
  sous_sections: [{ id: 'paie_cnss', libelle: 'Paie & CNSS' }, { id: 'irpp_css', libelle: 'IRPP & CSS' }],
  parametres: [
    p({ cle: 'cnss_salarie', libelle: 'Cotisation CNSS salarié', sous_section: 'paie_cnss', valeur: '9.18', source_legale: 'Régime CNSS' }),
    p({ cle: 'perte_emploi_salarie', libelle: "Assurance perte d'emploi — part salariale", sous_section: 'paie_cnss', valeur: '0.50', a_confirmer: true }),
    p({ cle: 'css_taux', libelle: 'Contribution sociale de solidarité', sous_section: 'irpp_css', valeur: '0.5', prochaine: { date_effet: '2027-01-01', valeur: '1.0', a_confirmer: true } }),
    p({ cle: 'bareme_irpp', libelle: "Barème annuel de l'IRPP", sous_section: 'irpp_css', valeur: SCALE, type: 'BAREME_JSON', unite: 'JSON', source_legale: 'CIRPP art. 44' }),
  ],
  a_confirmer: ['perte_emploi_salarie'], dernier_jour_declare: '2026-11-30', peut_modifier: true,
}
const base = { 'GET /api/parametres-financiers': LIST, 'GET /api/parametres-financiers/*': { lignes: [] } }
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE') })
afterEach(() => vi.unstubAllGlobals())

test('lists the parameters of a sub-section with the to-confirm banner and badge', async () => {
  mockApi(base)
  renderWithProviders(<FinancialParamsPage />)
  expect(await screen.findByText('Cotisation CNSS salarié')).toBeInTheDocument()
  expect(screen.getByText('9.18 %')).toBeInTheDocument()
  expect(screen.getByText(/1 paramètre.* à confirmer/)).toBeInTheDocument()
  expect(screen.getByText('À CONFIRMER')).toBeInTheDocument()
})

test('the next scheduled value is shown, and the IRPP scale is edited as a table and sent as JSON', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/parametres-financiers': { ok: true } })
  renderWithProviders(<FinancialParamsPage />)
  await u.click(await screen.findByRole('tab', { name: 'IRPP & CSS' }))
  expect(screen.getByText(/1\.0 % — /)).toBeInTheDocument()
  const row = screen.getByText("Barème annuel de l'IRPP").closest('tr')!
  await u.click(within(row).getByRole('button', { name: 'Nouvelle valeur' }))
  const dialog = within(await screen.findByRole('dialog'))
  const rates = dialog.getAllByLabelText('Taux (%)')
  await u.clear(rates[1])
  await u.type(rates[1], '12')
  await u.type(dialog.getByLabelText("Date d'effet"), '2027-01-01')
  await u.type(dialog.getByLabelText(/Source/), 'LF 2027')
  await u.click(dialog.getByRole('button', { name: 'Enregistrer la nouvelle valeur' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  const body = calls.find((c) => c.method === 'POST')!.body
  expect(body.cle).toBe('bareme_irpp')
  expect(JSON.parse(body.valeur)).toEqual([[5000, 0], [10000, 12], [20000, 25], [30000, 30], [40000, 33], [50000, 36], [70000, 38], [null, 40]])
  expect(body.date_effet).toBe('2027-01-01')
})

test('a refused value shows the server message (declared month)', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/parametres-financiers': () => fail(409, 'Date d\'effet refusée : déclaration mensuelle 2026-11 déposée') })
  renderWithProviders(<FinancialParamsPage />)
  const row = (await screen.findByText('Cotisation CNSS salarié')).closest('tr')!
  await u.click(within(row).getByRole('button', { name: 'Nouvelle valeur' }))
  const dialog = within(await screen.findByRole('dialog'))
  await u.clear(dialog.getByLabelText(/Valeur/))
  await u.type(dialog.getByLabelText(/Valeur/), '9.5')
  await u.type(dialog.getByLabelText("Date d'effet"), '2026-11-01')
  await u.type(dialog.getByLabelText(/Source/), 'test')
  await u.click(dialog.getByRole('button', { name: 'Enregistrer la nouvelle valeur' }))
  expect(await dialog.findByRole('alert')).toHaveTextContent('2026-11')
})
