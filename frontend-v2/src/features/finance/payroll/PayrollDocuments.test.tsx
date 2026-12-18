import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { PayrollPage } from './PayrollPage'
import { EmployeesPage } from '../../people/EmployeesPage'
import { isoToday } from '../../../lib/dates'

// Payroll phase 1: employee master data, bulk print, livre de paie, transfer orders, attestations (fictitious data)
const PERIODE = isoToday().slice(0, 7)
const z = { heures_sup: 0, primes: 0, indemnites: 0, absences: 0, irpp: 0, autres_retenues: 0, avances: 0 }
const SAL = [
  { id: 1, numero: `SAL-${PERIODE}-EMP-001`, employe_id: 1, periode: PERIODE, statut: 'BROUILLON', salaire_base: 1500, ...z, brut: 1500, cnss_salarie: 137.7, net_a_payer: 1362.3, cnss_patronal: 248.55, matricule: 'EMP-001', employe_nom: 'Testeur Un', avances_disponibles: 0 },
  { id: 2, numero: `SAL-${PERIODE}-EMP-002`, employe_id: 2, periode: PERIODE, statut: 'VALIDE', salaire_base: 1000, ...z, brut: 1000, cnss_salarie: 91.8, net_a_payer: 908.2, cnss_patronal: 165.7, matricule: 'EMP-002', employe_nom: 'Testeur Deux', avances_disponibles: 0 },
  { id: 3, numero: `SAL-${PERIODE}-EMP-003`, employe_id: 3, periode: PERIODE, statut: 'PAYE', salaire_base: 2000, ...z, brut: 2000, cnss_salarie: 183.6, net_a_payer: 1816.4, cnss_patronal: 331.4, mode_paiement: 'VIREMENT', date_paiement: '2026-11-05', matricule: 'EMP-003', employe_nom: 'Testeur Trois', avances_disponibles: 0 },
]
const LIST = { periode: PERIODE, salaires: SAL, totaux: { brut: 4500, cnss_salarie: 413.1, irpp: 0, avances: 0, net_a_payer: 4086.9, cnss_patronal: 745.65, cout_total: 5245.65 }, employes_sans_fiche: [], taux: { cnss_salarie: 9.18, cnss_patronal: 16.57, parametres: { cnss_salarie: '9.18', perte_emploi_salarie: '0', cnss_patronal: '16.57' } } }
const EMPS = [
  { id: 1, matricule: 'EMP-001', nom: 'Testeur', prenom: 'Un', poste: 'Soudeur', salaire_base: 1500, mode_paiement: 'VIREMENT', actif: true, avances_en_cours: 0, type_piece: 'CIN', numero_piece: '01234567', enfants: [] },
  { id: 2, matricule: 'EMP-002', nom: 'Testeur', prenom: 'Deux', salaire_base: 1000, mode_paiement: 'VIREMENT', actif: true, avances_en_cours: 0 },
]
const COMPTES = { comptes: [{ id: 1, code: 'CAISSE', nom: 'Caisse principale', type: 'CAISSE', actif: true }, { id: 2, code: 'BANQUE', nom: 'Banque principale', type: 'BANQUE', actif: true }] }
const pdf = () => new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } })
const base = { 'GET /api/paie/salaires': LIST, 'GET /api/paie/employes': EMPS, 'GET /api/tresorerie/comptes': COMPTES, 'GET /api/operateurs': [] }
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN') })
afterEach(() => vi.unstubAllGlobals())
const btn = (n: string | RegExp) => screen.getByRole('button', { name: n })
const dlg = () => within(screen.getByRole('dialog'))

test('P1.1 employee: a passport and the children list are sent; the count is not typed any more', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/paie/employes': { id: 9 } })
  renderWithProviders(<EmployeesPage />)
  await screen.findByText('Soudeur')
  await u.click(btn('Nouvel employé'))
  await u.type(dlg().getByLabelText('Nom'), 'Fictif')
  await u.type(dlg().getByLabelText('N° de pièce'), '1234567')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Une CIN compte 8 chiffres')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.click(dlg().getByLabelText("Pièce d'identité"))
  await u.click(await screen.findByRole('option', { name: 'Passeport' }))
  await u.clear(dlg().getByLabelText('N° de pièce'))
  await u.type(dlg().getByLabelText('N° de pièce'), 'AB123456')
  await u.click(dlg().getByRole('button', { name: 'Ajouter un enfant' }))
  await u.type(dlg().getByLabelText('Prénom', { selector: '#pe-k0-p' }), 'Aya')
  fireEvent.change(dlg().getByLabelText('Date de naissance', { selector: '#pe-k0-n' }), { target: { value: '2015-03-01' } })
  await u.click(dlg().getByLabelText('Étudiant non boursier'))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  const body = calls.find((c) => c.method === 'POST')!.body
  expect(body).toMatchObject({ nom: 'Fictif', type_piece: 'PASSEPORT', numero_piece: 'AB123456', enfants: [{ prenom: 'Aya', date_naissance: '2015-03-01', etudiant_non_boursier: true, handicape: false, a_charge: true, date_fin_charge: null }] })
  expect(body).not.toHaveProperty('nb_enfants')
})

test('P1.1 employee: an update sends the master data, an emptied field as null', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/paie/employes/1': { ok: true } })
  renderWithProviders(<EmployeesPage />)
  await u.click(await screen.findByText('Soudeur'))
  await u.type(dlg().getByLabelText('Catégorie professionnelle'), 'B')
  await u.type(dlg().getByLabelText('Centre de coût'), 'Atelier')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ type_piece: 'CIN', numero_piece: '01234567', categorie: 'B', centre_cout: 'Atelier', date_sortie: null, banque_id: null, parents_a_charge: 0 })
})

test('P1.3/P1.4 single payslip in French + Arabic; bulk print of the ticked slips', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/paie/salaires/2/fiche': pdf, 'GET /api/paie/salaires/fiches.pdf': pdf })
  renderWithProviders(<PayrollPage />)
  await screen.findByText('Testeur Deux')
  await u.click(screen.getByLabelText('Langue des fiches'))
  await u.click(await screen.findByRole('option', { name: 'Français + arabe' }))
  const row = screen.getByText('Testeur Deux').closest('tr')!
  await u.click(within(row).getByRole('button', { name: 'Fiche de paie (PDF)' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/paie/salaires/2/fiche')).toBe(true))
  expect(calls.find((c) => c.path === '/api/paie/salaires/2/fiche')!.url).toContain('lang=FR_AR')
  await u.click(btn('Imprimer les fiches'))
  // drafts are not ticked by default; untick the paid slip too
  expect(screen.getByRole('checkbox', { name: /Testeur Un/ })).not.toBeChecked()
  await u.click(screen.getByRole('checkbox', { name: /Testeur Trois/ }))
  await u.click(btn('PDF (1 fiches)'))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/paie/salaires/fiches.pdf')).toBe(true))
  const url = new URL(calls.find((c) => c.path === '/api/paie/salaires/fiches.pdf')!.url, 'http://x')
  expect(url.searchParams.get('ids')).toBe('2')
  expect(url.searchParams.get('periode')).toBe(PERIODE)
  expect(url.searchParams.get('brouillons')).toBeNull()
  // ticking the draft asks for the watermarked drafts
  await u.click(screen.getByRole('checkbox', { name: /Testeur Un/ }))
  await u.click(btn('PDF (2 fiches)'))
  await waitFor(() => expect(calls.filter((c) => c.path === '/api/paie/salaires/fiches.pdf').length).toBe(2))
  const url2 = new URL(calls.filter((c) => c.path === '/api/paie/salaires/fiches.pdf')[1].url, 'http://x')
  expect(url2.searchParams.get('ids')).toBe('1,2')
  expect(url2.searchParams.get('brouillons')).toBe('1')
})

test('P1.5/P1.8 livre de paie and monthly summary of the period', async () => {
  const u = userEvent.setup()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }))
  const xlsx = () => new Response('PK', { status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': 'attachment; filename="livre.xlsx"' } })
  const calls = mockApi({ ...base, 'GET /api/paie/livre': (c: { url: string }) => (c.url.includes('format=xlsx') ? xlsx() : pdf()), 'GET /api/paie/recap': pdf })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Livre & états' }))
  fireEvent.change(screen.getByLabelText('Mois'), { target: { value: '2026-12' } })
  await u.click(screen.getAllByRole('button', { name: 'Livre de paie (PDF)' })[0])
  await waitFor(() => expect(calls.some((c) => c.url.includes('/api/paie/livre?periode=2026-12'))).toBe(true))
  await u.click(screen.getAllByRole('button', { name: 'Excel' })[0])
  await waitFor(() => expect(calls.some((c) => c.url.includes('/api/paie/livre?periode=2026-12&format=xlsx'))).toBe(true))
  await u.click(btn('État mensuel de paie (PDF)'))
  await waitFor(() => expect(calls.some((c) => c.url.includes('/api/paie/recap?periode=2026-12'))).toBe(true))
})

test('P1.6 transfer order: prepare posts the period, shows the rejected slips; execute and cancel', async () => {
  const u = userEvent.setup()
  const ORDRES = { ordres: [{ id: 7, numero: 'OV-2026-0001', periode: PERIODE, compte_id: 2, date_execution: '2026-12-31', total: 2238.158, nb: 2, statut: 'PREPARE' }] }
  const calls = mockApi({
    ...base, 'GET /api/paie/virements': ORDRES,
    'POST /api/paie/virements': { id: 7, numero: 'OV-2026-0001', total: 2238.158, nb: 2, rejets: [{ salaire_id: 9, numero: 'SAL-X', nom: 'Sans Rib', motif: 'RIB manquant ou invalide' }], alertes: ['Testeur Deux : clé du RIB à vérifier'] },
    'POST /api/paie/virements/7/executer': { ok: true, payes: 2 }, 'POST /api/paie/virements/7/annuler': { ok: true },
  })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Virements' }))
  fireEvent.change(screen.getByLabelText("Date d'exécution"), { target: { value: '2026-12-31' } })
  await u.click(btn("Préparer l'ordre"))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/paie/virements')).toBe(true))
  expect(calls.find((c) => c.method === 'POST' && c.path === '/api/paie/virements')!.body).toEqual({ periode: PERIODE, date_execution: '2026-12-31' })
  expect(await screen.findByText(/Sans Rib \(SAL-X\) — RIB manquant/)).toBeInTheDocument()
  expect(screen.getByText(/clé du RIB à vérifier/)).toBeInTheDocument()
  expect(screen.getByText(/2\s238,158/, { selector: 'p' })).toBeInTheDocument()
  const row = (await screen.findByText('OV-2026-0001')).closest('tr')!
  await u.click(within(row).getByRole('button', { name: 'Marquer exécuté' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/paie/virements/7/executer')).toBe(true))
  await u.click(within(row).getByRole('button', { name: 'Annuler' }))
  await u.type(screen.getByLabelText(/Motif/), 'Erreur de compte')
  await u.click(btn('Confirmer l’annulation'))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/paie/virements/7/annuler')).toBe(true))
  expect(calls.find((c) => c.path === '/api/paie/virements/7/annuler')!.body).toEqual({ motif: 'Erreur de compte' })
})

test('P1.6 transfer order refused: the rejected slips are listed with the reason', async () => {
  const u = userEvent.setup()
  const detail = { code: 'AUCUNE_FICHE', rejets: [{ salaire_id: 9, numero: 'SAL-X', nom: 'Sans Rib', motif: 'RIB manquant ou invalide' }], message: 'Aucune fiche validée payable par virement' }
  mockApi({ ...base, 'GET /api/paie/virements': { ordres: [] }, 'POST /api/paie/virements': () => new Response(JSON.stringify({ ok: false, error: detail, detail }), { status: 409, headers: { 'content-type': 'application/json' } }) })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Virements' }))
  await u.click(btn("Préparer l'ordre"))
  expect(await screen.findByText(/Sans Rib \(SAL-X\)/)).toBeInTheDocument()
  expect(screen.getByRole('alert')).toBeInTheDocument()
})

test('P1.7 attestation: issue posts the type, employee and options; a refusal is shown', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    ...base, 'GET /api/paie/attestations': { attestations: [] },
    'POST /api/paie/attestations': (c: { body: { type: string } }) => (c.body.type === 'CERTIFICAT_TRAVAIL'
      ? fail(409, 'Certificat de travail : renseignez d’abord la date de sortie du salarié')
      : { id: 4, numero: 'ATT-2026-0004', type: c.body.type }),
    'GET /api/paie/attestations/4/pdf': pdf,
  })
  renderWithProviders(<PayrollPage />)
  await u.click(await screen.findByRole('tab', { name: 'Attestations' }))
  await u.click(btn('Établir et imprimer'))
  expect(await screen.findByText('Choisissez le salarié')).toBeInTheDocument()
  await u.click(screen.getByLabelText('Type'))
  await u.click(await screen.findByRole('option', { name: 'Attestation de salaire' }))
  await u.click(screen.getByLabelText('Employé'))
  await u.click(await screen.findByRole('option', { name: /EMP-002/ }))
  await u.type(screen.getByLabelText('Nombre de mois'), '12')
  await u.click(btn('Établir et imprimer'))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ type: 'ATTESTATION_SALAIRE', employe_id: 2, salaire_mode: 'MOYENNE', nb_mois: 12 })
  expect(await screen.findByText('ATT-2026-0004 établie')).toBeInTheDocument()
  await u.click(screen.getByLabelText('Type'))
  await u.click(await screen.findByRole('option', { name: 'Certificat de travail' }))
  await u.click(btn('Établir et imprimer'))
  expect(await screen.findByRole('alert')).toHaveTextContent('date de sortie')
})
