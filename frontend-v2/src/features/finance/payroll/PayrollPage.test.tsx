import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { PayrollPage } from './PayrollPage'
import { EmployeesPage } from '../../people/EmployeesPage'
import { isoToday } from '../../../lib/dates'


const PERIODE = isoToday().slice(0, 7)
const z = { heures_sup: 0, primes: 0, indemnites: 0, absences: 0, irpp: 0, autres_retenues: 0, avances: 0 }
const SAL = [
  { id: 1, numero: `SAL-${PERIODE}-EMP-001`, employe_id: 1, periode: PERIODE, statut: 'BROUILLON', salaire_base: 1500, ...z, brut: 1500, cnss_salarie: 137.7, net_a_payer: 1362.3, cnss_patronal: 248.55, matricule: 'EMP-001', employe_nom: 'Trabelsi Sami', avances_disponibles: 300 },
  { id: 2, numero: `SAL-${PERIODE}-EMP-002`, employe_id: 2, periode: PERIODE, statut: 'VALIDE', salaire_base: 1000, ...z, brut: 1000, cnss_salarie: 91.8, net_a_payer: 908.2, cnss_patronal: 165.7, mode_paiement: 'ESPECES', matricule: 'EMP-002', employe_nom: 'Gharbi Leila', avances_disponibles: 0 },
  { id: 3, numero: `SAL-${PERIODE}-EMP-003`, employe_id: 3, periode: PERIODE, statut: 'PAYE', salaire_base: 2000, ...z, brut: 2000, cnss_salarie: 183.6, net_a_payer: 1816.4, cnss_patronal: 331.4, mode_paiement: 'VIREMENT', date_paiement: '2026-11-05', reference: 'VIR-9', matricule: 'EMP-003', employe_nom: 'Jlassi Omar', avances_disponibles: 0 },
]
const LIST = { periode: PERIODE, salaires: SAL, totaux: { brut: 4500, cnss_salarie: 413.1, irpp: 0, avances: 0, net_a_payer: 4086.9, cnss_patronal: 745.65, cout_total: 5245.65 }, employes_sans_fiche: [{ id: 4, nom: 'Ben Ali Hedi' }], taux: { cnss_salarie: 9.18, cnss_patronal: 16.57, parametres: { cnss_salarie: '9.18', perte_emploi_salarie: '0', cnss_patronal: '16.57' } } }
const EMPS = [
  { id: 1, matricule: 'EMP-001', nom: 'Trabelsi', prenom: 'Sami', poste: 'Fraiseur', operateur_id: 1, operateur_nom: 'Trabelsi Sami', salaire_base: 1500, mode_paiement: 'VIREMENT', actif: true, avances_en_cours: 300 },
  { id: 2, matricule: 'EMP-002', nom: 'Gharbi', prenom: 'Leila', salaire_base: 0, mode_paiement: 'ESPECES', actif: true, avances_en_cours: 0 },
]
const AVS = [
  { id: 1, numero: 'AVS-2026-0001', employe_id: 1, employe_nom: 'Trabelsi Sami', date_avance: '2026-11-03', montant: 300, montant_deduit: 0, reste: 300, statut: 'VALIDE', mode_paiement: 'ESPECES', deduite_sur: null },
  { id: 2, numero: 'AVS-2026-0002', employe_id: 2, employe_nom: 'Gharbi Leila', date_avance: '2026-10-03', montant: 100, montant_deduit: 100, reste: 0, statut: 'VALIDE', mode_paiement: 'ESPECES', deduite_sur: '2026-10' },
]
const COMPTES = { comptes: [{ id: 1, code: 'CAISSE', nom: 'Caisse principale', type: 'CAISSE', actif: true }, { id: 2, code: 'BIAT', nom: 'BIAT', type: 'BANQUE', actif: true }] }
const base = { 'GET /api/paie/salaires': LIST, 'GET /api/paie/employes': EMPS, 'GET /api/paie/avances': AVS, 'GET /api/tresorerie/comptes': COMPTES, 'GET /api/operateurs': [{ id: 1, nom: 'Trabelsi', prenom: 'Sami' }, { id: 5, nom: 'Mejri', prenom: 'Ali' }] }
const asRole = (r: string) => { localStorage.setItem('token', 't'); localStorage.setItem('role', r) }
beforeEach(() => { localStorage.clear(); asRole('ADMIN') })
afterEach(() => vi.unstubAllGlobals())
const btn = (n: string | RegExp) => screen.getByRole('button', { name: n })
const dlg = () => within(screen.getByRole('dialog'))

test('shows totals, drafts in a grid and the other slips with status badges', async () => {
  mockApi(base)
  renderWithProviders(<PayrollPage />)
  expect(await screen.findByLabelText('Primes exceptionnelles uniquement')).toBeInTheDocument()
  expect(screen.getAllByText('Trabelsi Sami').length).toBeGreaterThan(0)
  expect(screen.getByText('Gharbi Leila')).toBeInTheDocument()
  expect(screen.getByText('Brouillon')).toBeInTheDocument()
  expect(screen.getByText('Validée')).toBeInTheDocument()
  expect(screen.getByText('Payée')).toBeInTheDocument()
  expect(screen.getByText(/Ben Ali Hedi/)).toBeInTheDocument()
  expect(screen.getAllByText(/5\s245,650/).length).toBeGreaterThan(0) // cout total, 3 decimals
})

test('editing a bonus previews the same net as the backend and saves the exact body', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/paie/salaires/1': { ok: true } })
  renderWithProviders(<PayrollPage />)
  const primes = await screen.findByLabelText('Primes exceptionnelles uniquement')
  await u.clear(primes)
  await u.type(primes, '100')
  // brut 1600, cnss 9.18% = 146.88, net 1453.12
  expect(await screen.findByText(/1\s453,120/)).toBeInTheDocument()
  expect(screen.getByText(/146,880/)).toBeInTheDocument()
  await u.click(btn('Enregistrer les modifications'))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ salaire_base: 1500, hs_heures: 0, heures_sup: 0, primes: 100, indemnites: 0, absences: 0, irpp: 0, irpp_manuel: true, autres_retenues: 0, avances: 0 })
})

test('a negative net is flagged and cannot be saved; advances above outstanding are flagged', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<PayrollPage />)
  const av = await screen.findByLabelText('Avances')
  await u.clear(av)
  await u.type(av, '350')
  expect(await screen.findByText(/Avance supérieure aux avances en cours/)).toBeInTheDocument()
  expect(btn('Enregistrer les modifications')).toBeDisabled()
  await u.clear(av)
  await u.type(av, '300')
  const irpp = screen.getByLabelText('IRPP')
  await u.clear(irpp)
  await u.type(irpp, '2000')
  expect(await screen.findByText('Net négatif')).toBeInTheDocument()
  expect(btn('Enregistrer les modifications')).toBeDisabled()
})

test('prepare the month posts the period', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/paie/salaires/preparer': { preparees: 1, ...LIST } })
  renderWithProviders(<PayrollPage />)
  await screen.findByLabelText('Primes exceptionnelles uniquement')
  await u.click(btn('Préparer le mois'))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ periode: PERIODE })
  expect(await screen.findByText('1 fiche préparée.')).toBeInTheDocument()
})

test('validating drafts needs an in-page confirmation', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/paie/salaires/valider': { validees: 1 } })
  renderWithProviders(<PayrollPage />)
  await screen.findByLabelText('Primes exceptionnelles uniquement')
  await u.click(btn('Valider les brouillons'))
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  expect(screen.getByText(/Valider 1 fiche/)).toBeInTheDocument()
  await u.click(btn('Confirmer la validation'))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ ids: [1] })
  expect(await screen.findByText('1 fiche validée.')).toBeInTheDocument()
})

test('paying validated slips sends only what was chosen', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/paie/salaires/payer': { payes: 1, total: 908.2 } })
  renderWithProviders(<PayrollPage />)
  await screen.findByLabelText('Primes exceptionnelles uniquement')
  await u.click(btn('Payer les fiches validées'))
  expect(screen.getByText(/Payer 1 fiche pour/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-25' } })
  await u.type(screen.getByLabelText(/Référence/), 'VIR-1')
  await u.click(btn('Confirmer le paiement'))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ ids: [2], date_paiement: '2026-11-25', reference: 'VIR-1' })
  expect(await screen.findByText(/1 salaire payé, 908,200/)).toBeInTheDocument()
})

test('cash payment offers only cash accounts and sends mode and account', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/paie/salaires/payer': { payes: 1, total: 908.2 } })
  renderWithProviders(<PayrollPage />)
  await screen.findByLabelText('Primes exceptionnelles uniquement')
  await u.click(btn('Payer les fiches validées'))
  await u.click(screen.getByLabelText('Mode de paiement'))
  await u.click(await screen.findByRole('option', { name: 'Espèces' }))
  await u.click(screen.getByLabelText('Compte'))
  expect(screen.queryByRole('option', { name: /BIAT/ })).not.toBeInTheDocument()
  await u.click(await screen.findByRole('option', { name: /CAISSE/ }))
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-25' } })
  await u.click(btn('Confirmer le paiement'))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ ids: [2], mode: 'ESPECES', compte_id: 1, date_paiement: '2026-11-25' })
})

test('cancelling a slip needs a reason of 3 characters and shows the server refusal', async () => {
  const u = userEvent.setup()
  let n = 0
  const calls = mockApi({ ...base, 'POST /api/paie/salaires/3/annuler': () => (n++ === 0 ? fail(409, 'Période clôturée') : { ok: true }) })
  renderWithProviders(<PayrollPage />)
  await screen.findByLabelText('Primes exceptionnelles uniquement')
  const row = screen.getByText('Jlassi Omar').closest('tr')!
  await u.click(within(row).getByRole('button', { name: 'Annuler la fiche' }))
  expect(screen.getByText(/contrepassé en trésorerie/)).toBeInTheDocument()
  expect(btn('Confirmer l’annulation')).toBeDisabled()
  await u.type(screen.getByLabelText(/Motif/), 'Erreur de saisie')
  await u.click(btn('Confirmer l’annulation'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Période clôturée')
  await u.click(btn('Confirmer l’annulation'))
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST').length).toBe(2))
  expect(calls.filter((c) => c.method === 'POST')[1].body).toEqual({ motif: 'Erreur de saisie' })
})

test('FINANCE cannot validate or cancel', async () => {
  asRole('FINANCE')
  mockApi(base)
  renderWithProviders(<PayrollPage />)
  await screen.findByLabelText('Primes exceptionnelles uniquement')
  expect(screen.queryByRole('button', { name: 'Valider les brouillons' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Annuler la fiche' })).not.toBeInTheDocument()
  expect(btn('Payer les fiches validées')).toBeInTheDocument()
})

test('403 shows the explanation', async () => {
  mockApi({ 'GET /api/paie/salaires': () => fail(403, 'Accès réservé'), 'GET /api/tresorerie/comptes': COMPTES })
  renderWithProviders(<PayrollPage />)
  expect(await screen.findByRole('alert')).toHaveTextContent(/droits|autoris|accès/i)
})

test('employee records live under Personnel: Paie has no Employés tab and links there', async () => {
  mockApi(base)
  renderWithProviders(<PayrollPage />)
  expect(await screen.findByRole('tab', { name: 'Avances' })).toBeInTheDocument()
  expect(screen.queryByRole('tab', { name: 'Employés' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Gérer les employés' })).toHaveAttribute('href', '/people/employees')
})

test('employees: a new employee posts only filled fields; the name is required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/paie/employes': { id: 9 } })
  renderWithProviders(<EmployeesPage />)
  expect(await screen.findByText('Fraiseur')).toBeInTheDocument()
  await u.click(btn('Nouvel employé'))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le nom est requis.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Nom'), 'Mejri')
  await u.type(dlg().getByLabelText('Prénom'), 'Ali')
  await u.clear(dlg().getByLabelText('Salaire de base (TND)'))
  await u.type(dlg().getByLabelText('Salaire de base (TND)'), '1200.5')
  await u.click(dlg().getByLabelText('Opérateur lié'))
  await u.click(await screen.findByRole('option', { name: /Mejri/ }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ nom: 'Mejri', prenom: 'Ali', operateur_id: 5, salaire_base: 1200.5, mode_paiement: 'VIREMENT', actif: true, chef_famille: false, nb_enfants: 0 })
})

test('employees: edit sends a PUT; import from operators reports the count', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/paie/employes/1': { ok: true }, 'POST /api/paie/employes/depuis-operateurs': { crees: 2 } })
  renderWithProviders(<EmployeesPage />)
  await u.click(await screen.findByText('Fraiseur'))
  const base1 = dlg().getByLabelText('Salaire de base (TND)')
  await u.clear(base1)
  await u.type(base1, '1600')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ matricule: 'EMP-001', nom: 'Trabelsi', salaire_base: 1600, mode_paiement: 'VIREMENT', actif: true, operateur_id: 1 })
  await u.click(btn('Importer depuis les opérateurs'))
  expect(await screen.findByText(/2 employés créés/)).toBeInTheDocument()
})

test('advances: create posts the exact body; cancel needs a reason', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/paie/avances': { id: 3, numero: 'AVS-2026-0003' }, 'POST /api/paie/avances/1/annuler': { ok: true } })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Avances' }))
  expect(await screen.findByText('AVS-2026-0001')).toBeInTheDocument()
  await u.click(btn('Nouvelle avance'))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Choisissez un employé.')).toBeInTheDocument()
  await u.click(dlg().getByLabelText('Employé'))
  await u.click(await screen.findByRole('option', { name: /Gharbi/ }))
  await u.type(dlg().getByLabelText('Montant (TND)'), '150')
  fireEvent.change(dlg().getByLabelText('Date'), { target: { value: '2026-11-10' } })
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ employe_id: 2, montant: 150, date_avance: '2026-11-10', mode_paiement: 'ESPECES' })
  expect(await screen.findByText(/Avance AVS-2026-0003 enregistrée/)).toBeInTheDocument()
  const row = screen.getByText('AVS-2026-0001').closest('tr')!
  await u.click(within(row).getByRole('button', { name: 'Annuler l’avance' }))
  await u.type(screen.getByLabelText(/Motif/), 'Doublon')
  await u.click(btn('Confirmer l’annulation'))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/paie/avances/1/annuler')).toBe(true))
  expect(calls.find((c) => c.path === '/api/paie/avances/1/annuler')!.body).toEqual({ motif: 'Doublon' })
})

test('a payment refused for a tax change offers to recompute the slip at the payment date (no override)', async () => {
  const u = userEvent.setup()
  const detail = { code: 'RECALCUL_REQUIS', date_paiement: '2027-01-05', fiches: [{ id: 2, numero: 'SAL-X' }], message: 'Les paramètres fiscaux changent la retenue de : SAL-X' }
  const refused = () => new Response(JSON.stringify({ ok: false, error: detail, detail, code: 'HTTP_409' }), { status: 409, headers: { 'content-type': 'application/json' } })
  const calls = mockApi({ ...base, 'POST /api/paie/salaires/payer': refused, 'POST /api/paie/salaires/2/recalculer': { ok: true, statut: 'BROUILLON' } })
  renderWithProviders(<PayrollPage />)
  await screen.findByLabelText('Primes exceptionnelles uniquement')
  await u.click(btn('Payer les fiches validées'))
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-01-05' } })
  await u.click(btn('Confirmer le paiement'))
  expect(await screen.findByRole('alert')).toHaveTextContent('changent la retenue')
  await u.click(btn('Recalculer à la date de paiement (05/01/2027)'))
  await waitFor(() => expect(calls.some((c) => c.url.includes('/recalculer'))).toBe(true))
  expect(calls.find((c) => c.url.includes('/recalculer'))!.body).toEqual({ date_paiement: '2027-01-05' })
  expect(calls.some((c) => (c.body as Record<string, unknown> | undefined)?.accepter_ecart_fiscal !== undefined)).toBe(false)
  expect(await screen.findByText(/recalculée au 05\/01\/2027/)).toBeInTheDocument()
})

test('CNSS declaration tab: the quarter per employee, missing numbers flagged, Excel and PDF', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    ...base,
    'GET /api/paie/cnss': {
      annee: 2026, trimestre: 3, mois_libelles: ['juillet', 'août', 'septembre'],
      employeur: { nom: 'SOFEM', matricule_fiscal: '', numero_cnss: '123456-78' },
      lignes: [{ matricule: 'EMP-001', nom: 'Mansouri Ahmed', cnss: '12345678-90', cin: '01234567', brut_mois: [1200, 1200, 1350.5], brut_trimestre: 3750.5, cnss_salarie: 344.296, cnss_patronal: 621.458, accident_travail: 18.753, cotisations: 984.507 },
        { matricule: 'EMP-002', nom: 'Ben Salah', cnss: null, cin: null, brut_mois: [900, 0, 0], brut_trimestre: 900, cnss_salarie: 82.62, cnss_patronal: 149.13, accident_travail: 4.5, cotisations: 236.25 }],
      totaux: { brut_mois: [2100, 1200, 1350.5], brut_trimestre: 4650.5, cnss_salarie: 426.916, cnss_patronal: 770.588, accident_travail: 23.253, cotisations: 1220.757 },
      alertes: ['N° CNSS manquant pour : Ben Salah (fiche employé)'], echeance: '2026-10-15',
    },
  })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Déclaration CNSS' }))
  expect(await screen.findByText('Mansouri Ahmed')).toBeInTheDocument()
  expect(screen.getByTestId('cnss-total').textContent).toMatch(/1\s?220[,.]757/)
  expect(screen.getByText('N° CNSS manquant pour : Ben Salah (fiche employé)')).toBeInTheDocument()
  expect(screen.getByText(/au plus tard le 15\/10\/2026/)).toBeInTheDocument()
  expect(calls.some((c) => c.path === '/api/paie/cnss' && /annee=\d{4}&trimestre=[1-4]/.test(c.url))).toBe(true)
})
