import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { PayrollPage } from './PayrollPage'
import { EmployeesPage } from '../../people/EmployeesPage'
import { FinancialParamsPage } from '../parameters/FinancialParamsPage'
import { isoToday } from '../../../lib/dates'

// Payroll phase 1 review fixes and the user's decisions (regimes, bank list, set-up checklist) — fictitious data
const PERIODE = isoToday().slice(0, 7)
const LIST = { periode: PERIODE, salaires: [], totaux: { brut: 0, cnss_salarie: 0, irpp: 0, avances: 0, net_a_payer: 0, cnss_patronal: 0, cout_total: 0 }, employes_sans_fiche: [], taux: { cnss_salarie: 9.18, cnss_patronal: 16.57, parametres: {} } }
const EMPS = [{ id: 1, matricule: 'EMP-001', nom: 'Testeur', prenom: 'Un', poste: 'Soudeur', salaire_base: 1500, mode_paiement: 'VIREMENT', actif: true, avances_en_cours: 0, enfants: [] }]
const BANQUES = {
  banques: [
    { id: 11, code: 'AMEN', nom: 'Amen Bank', code_rib: '07', bic: 'CFCTTNTT', format_virement: 'GENERIC_CSV', actif: true, a_confirmer: true },
    { id: 12, code: 'BIAT', nom: 'Banque Internationale Arabe de Tunisie', code_rib: '08', bic: 'BIATTNTT', format_virement: 'GENERIC_CSV', actif: true, a_confirmer: false },
  ],
  formats: [{ code: 'GENERIC_CSV', libelle: 'CSV de contrôle (pas le format de la banque)' }],
}
const CONFIG = {
  date: '2026-12-18', complet: false, manquants: 2, items: [
    { code: 'cnss_employeur', ok: true, libelle: "N° d'affiliation CNSS employeur", lien: '/finance/parameters?tab=paie_cnss&cle=employeur_cnss_numero', bloquant: true },
    { code: 'code_exploitation', ok: false, libelle: "Code d'exploitation CNSS", lien: '/finance/parameters?tab=paie_cnss&cle=employeur_cnss_code_exploitation', bloquant: true },
    { code: 'smig_smig_mensuel_40', ok: false, libelle: 'SMIG 40 h 2027 non saisi (mensuel)', lien: '/finance/parameters?tab=smig_smag&cle=smig_mensuel_40', bloquant: false },
  ],
}
const COMPTES = { comptes: [{ id: 2, code: 'BANQUE', nom: 'Banque principale', type: 'BANQUE', actif: true }] }
const base = { 'GET /api/paie/salaires': LIST, 'GET /api/paie/employes': EMPS, 'GET /api/tresorerie/comptes': COMPTES, 'GET /api/operateurs': [], 'GET /api/parametres-financiers/banques': BANQUES, 'GET /api/paie/configuration': CONFIG }
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN') })
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('set-up checklist: missing items link to where they are filled, the SMIG warning is listed', async () => {
  mockApi(base)
  renderWithProviders(<PayrollPage />)
  expect(await screen.findByText(/Configuration de la paie : 2 points à compléter/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: "Code d'exploitation CNSS" })).toHaveAttribute('href', '/finance/parameters?tab=paie_cnss&cle=employeur_cnss_code_exploitation')
  expect(screen.getByRole('link', { name: /SMIG 40 h 2027 non saisi/ })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: "N° d'affiliation CNSS employeur" })).toBeNull()
})

test('employee: regime and bank from the list; a typed RIB picks the bank, a different bank is flagged', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/paie/employes': { id: 9 } })
  renderWithProviders(<EmployeesPage />)
  await screen.findByText('Soudeur')
  await u.click(screen.getByRole('button', { name: 'Nouvel employé' }))
  await u.type(dlg().getByLabelText('Nom'), 'Fictif')
  await u.type(dlg().getByLabelText('RIB'), '07012345678901234520')
  await u.click(dlg().getByLabelText('Régime horaire'))
  await u.click(await screen.findByRole('option', { name: '40 h' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/paie/employes')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ nom: 'Fictif', rib: '07012345678901234520', banque_id: 11, regime_horaire: '40' })
})

test('employee: a RIB that disagrees with the chosen bank shows a warning', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<EmployeesPage />)
  await screen.findByText('Soudeur')
  await u.click(screen.getByRole('button', { name: 'Nouvel employé' }))
  await u.click(dlg().getByLabelText('Banque'))
  await u.click(await screen.findByRole('option', { name: /Banque Internationale Arabe/ }))
  await u.type(dlg().getByLabelText('RIB'), '07012345678901234520')
  expect(await dlg().findByText(/Le RIB commence par 07 \(Amen Bank\)/)).toBeInTheDocument()
})

test('transfer order: a slip to recompute at the execution date is shown with its button (review R1.1)', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    ...base, 'GET /api/paie/virements': { ordres: [] },
    'POST /api/paie/virements': { id: 7, numero: 'OV-2027-0001', total: 950, nb: 1, alertes: [], rejets: [{ salaire_id: 4, numero: 'SAL-X', nom: 'Testeur Un', code: 'RECALCUL_REQUIS', motif: "Recalcul requis à la date d'exécution du 05/01/2027", ecarts: { net_a_payer: [1288.158, 1281.757] } }] },
    'POST /api/paie/salaires/4/recalculer': { ok: true },
  })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Virements' }))
  fireEvent.change(screen.getByLabelText("Date d'exécution"), { target: { value: '2027-01-05' } })
  await u.click(screen.getByRole('button', { name: "Préparer l'ordre" }))
  expect(await screen.findByText(/Recalcul requis à la date d'exécution du 05\/01\/2027/)).toBeInTheDocument()
  expect(screen.getByText(/1\s288,158.*1\s281,757/)).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Recalculer à la date de paiement' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/paie/salaires/4/recalculer')).toBe(true))
  expect(calls.find((c) => c.path === '/api/paie/salaires/4/recalculer')!.body).toEqual({ date_paiement: '2027-01-05' })
  expect(await screen.findByText(/SAL-X recalculée à la date d'exécution/)).toBeInTheDocument()
})

test('financial parameters › Banques: list with RIB code and badge; FINANCE adds a bank', async () => {
  localStorage.setItem('role', 'FINANCE')
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/parametres-financiers': { date: '2026-12-18', sous_sections: [{ id: 'paie_cnss', libelle: 'Paie & CNSS' }], parametres: [], a_confirmer: [], peut_modifier: true },
    'GET /api/parametres-financiers/banques': BANQUES, 'POST /api/parametres-financiers/banques': { ok: true, id: 13 }, 'GET /api/tresorerie/comptes': COMPTES,
  })
  renderWithProviders(<FinancialParamsPage />, '/finance/parameters?tab=banques')
  expect(await screen.findByText('Amen Bank')).toBeInTheDocument()
  expect(screen.getByText('07')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Nouvelle banque' }))
  await u.type(dlg().getByLabelText('Code'), 'TST')
  await u.type(dlg().getByLabelText('Nom'), 'Banque fictive')
  await u.type(dlg().getByLabelText('Code RIB'), '99')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/parametres-financiers/banques')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ code: 'TST', nom: 'Banque fictive', code_rib: '99', format_virement: 'GENERIC_CSV' })
})
