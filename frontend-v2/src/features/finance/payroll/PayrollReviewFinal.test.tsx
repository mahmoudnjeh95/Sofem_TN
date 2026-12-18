import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { PayrollPage } from './PayrollPage'
import { EmployeesPage } from '../../people/EmployeesPage'
import { isoToday } from '../../../lib/dates'

// Accountant's final review of payroll phases 0-1 (RF.1, RF.2, RF.3) — fictitious data only
const PERIODE = isoToday().slice(0, 7)
const LIST = { periode: PERIODE, salaires: [], totaux: { brut: 0, cnss_salarie: 0, irpp: 0, avances: 0, net_a_payer: 0, cnss_patronal: 0, cout_total: 0 }, employes_sans_fiche: [], taux: { cnss_salarie: 9.18, cnss_patronal: 16.57, parametres: {} } }
const BANQUES = {
  banques: [
    { id: 11, code: 'AMEN', nom: 'Amen Bank', code_rib: '07', bic: 'CFCTTNTT', format_virement: 'GENERIC_CSV', actif: true, a_confirmer: true },
    { id: 12, code: 'BIAT', nom: 'Banque Internationale Arabe de Tunisie', code_rib: '08', bic: 'BIATTNTT', format_virement: 'GENERIC_CSV', actif: true, a_confirmer: false },
  ],
  formats: [{ code: 'GENERIC_CSV', libelle: 'CSV de contrôle (pas le format de la banque)' }],
}
const CONFIG = { date: '2026-12-18', complet: true, manquants: 0, items: [] }
const base = { 'GET /api/paie/salaires': LIST, 'GET /api/tresorerie/comptes': { comptes: [] }, 'GET /api/operateurs': [], 'GET /api/parametres-financiers/banques': BANQUES, 'GET /api/paie/configuration': CONFIG }
const LIGNE = {
  matricule: 'EMP-001', nom: 'EXEMPLE Salarié A', cnss: '12345678-90', cin: '01234567', brut_mois: [1000, 1000, 1000], brut_trimestre: 3000,
  base_mois: [1000, 1000, 1000], base_trimestre: 3000, cnss_salarie: 290.4, cnss_patronal: 512.1, cnss_salarie_seul: 275.4, cnss_patronal_seul: 497.1,
  perte_emploi_salarie: 15, perte_emploi_patronal: 15, accident_travail: 15, cotisations: 817.5,
}
const DECL = {
  annee: 2026, trimestre: 4, mois_libelles: ['octobre', 'novembre', 'décembre'], employeur: { nom: 'SOFEM', matricule_fiscal: '', numero_cnss: '12345678-12' },
  lignes: [LIGNE], totaux: { ...LIGNE }, alertes: [], echeance: '2027-01-15', brouillons: 0, depot: null, peut_deposer: true,
}
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE') })
afterEach(() => vi.unstubAllGlobals())

test('CNSS declaration: job-loss insurance apart, "Marquer déposée" with date and reference (RF.1, RF.2)', async () => {
  const u = userEvent.setup()
  let filed = false
  const calls = mockApi({
    ...base,
    'GET /api/paie/cnss': () => (filed ? { ...DECL, depot: { statut: 'DEPOSEE', date_depot: '2027-01-15', reference: 'DS-T4', depose_par: 'Rim Exemple' } } : DECL),
    'POST /api/paie/cnss/deposer': () => { filed = true; return { ...DECL, depot: { statut: 'DEPOSEE', date_depot: '2027-01-15', reference: 'DS-T4', depose_par: 'Rim Exemple' } } },
  })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Déclaration CNSS' }))
  expect(await screen.findByText('EXEMPLE Salarié A')).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: "Perte d'emploi" })).toBeInTheDocument()
  expect(screen.getByText("Perte d'emploi — part salariale")).toBeInTheDocument()
  const date = screen.getByLabelText('Date du dépôt')
  await u.clear(date)
  await u.type(date, '2027-01-15')
  await u.type(screen.getByLabelText('Référence du dépôt (facultatif)'), 'DS-T4')
  await u.click(screen.getByRole('button', { name: 'Marquer déposée' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/paie/cnss/deposer')).toBe(true))
  expect(calls.find((c) => c.path === '/api/paie/cnss/deposer')!.body).toMatchObject({ date_depot: '2027-01-15', reference: 'DS-T4' })
  expect(await screen.findByTestId('cnss-depot')).toHaveTextContent(/Déposée le 15\/01\/2027 — réf\. DS-T4/)
  expect(screen.getByRole('button', { name: 'Annuler le dépôt' })).toBeInTheDocument()
})

test('CNSS declaration: drafts block the filing; a manager cannot file', async () => {
  mockApi({ ...base, 'GET /api/paie/cnss': { ...DECL, brouillons: 2 } })
  const u = userEvent.setup()
  const { unmount } = renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Déclaration CNSS' }))
  expect(await screen.findByRole('button', { name: 'Marquer déposée' })).toBeDisabled()
  unmount()
  localStorage.setItem('role', 'MANAGER')
  mockApi({ ...base, 'GET /api/paie/cnss': { ...DECL, peut_deposer: false } })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Déclaration CNSS' }))
  await screen.findByText('EXEMPLE Salarié A')
  expect(screen.queryByRole('button', { name: 'Marquer déposée' })).toBeNull()
})

test('employee file: a RIB already on file proposes its bank, to be checked (RF.3)', async () => {
  localStorage.setItem('role', 'ADMIN')
  const u = userEvent.setup()
  const EMPS = [{ id: 1, matricule: 'EMP-002', nom: 'EXEMPLE', prenom: 'B', poste: 'Comptable', salaire_base: 1200, mode_paiement: 'VIREMENT', actif: true, avances_en_cours: 0, enfants: [], rib: '08012345678901234567', banque_id: null }]
  const calls = mockApi({ ...base, 'GET /api/paie/employes': EMPS, 'PUT /api/paie/employes/1': { id: 1 } })
  renderWithProviders(<EmployeesPage />)
  await u.click(await screen.findByText('Comptable'))
  const dlg = within(screen.getByRole('dialog'))
  expect(await dlg.findByText('Banque déduite du RIB — vérifiez')).toBeInTheDocument()
  await u.click(dlg.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ banque_id: 12 })
})
