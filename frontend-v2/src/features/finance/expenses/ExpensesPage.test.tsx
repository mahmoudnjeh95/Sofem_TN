import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { isoToday } from '../../../lib/dates'
import { money } from '../../../lib/format'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { ExpensesPage } from './ExpensesPage'


const CATS = [
  { id: 1, code: 'TRANSPORT', nom: 'Transport', compte_comptable: '6110', tva_deductible: true, actif: true },
  { id: 2, code: 'SOUS_TRAIT', nom: 'Sous-traitance', tva_deductible: true, actif: true },
  { id: 3, code: 'ANCIENNE', nom: 'Ancienne catégorie', tva_deductible: false, actif: false },
]
const CHARGES = [
  { id: 1, numero: 'DEP-2026-0001', date_charge: '2026-11-03', categorie_id: 1, categorie_nom: 'Transport', fournisseur_nom: 'Gasoil Sud', libelle: 'Gasoil camion', numero_piece: 'T-88', montant_ht: 100, taux_tva: 19, montant_tva: 19, timbre: 0, montant_ttc: 119, statut: 'PAYEE', date_echeance: '2026-11-03', mode_paiement: 'VIREMENT', compte_id: 3, compte_nom: 'BIAT', date_paiement: '2026-11-03', reference_paiement: 'V-1', a_justificatif: true, justificatif_nom: 'ticket.pdf' },
  { id: 2, numero: 'DEP-2026-0002', date_charge: '2026-11-10', categorie_id: 2, categorie_nom: 'Sous-traitance', fournisseur_nom: 'Thermo Tunis', libelle: 'Traitement thermique', montant_ht: 800, taux_tva: 19, montant_tva: 152, timbre: 1, montant_ttc: 953, of_id: 7, of_numero: 'OF-0007', statut: 'A_APPROUVER', date_echeance: '2026-11-10', a_justificatif: false },
  { id: 3, numero: 'DEP-2026-0003', date_charge: '2026-11-12', categorie_id: 1, categorie_nom: 'Transport', libelle: 'Livraison acier', montant_ht: 50, taux_tva: 0, montant_tva: 0, timbre: 0, montant_ttc: 50, machine_id: 1, machine_nom: 'Tour CNC', statut: 'APPROUVEE', date_echeance: '2026-11-20', a_justificatif: false },
  { id: 4, numero: 'DEP-2026-0004', date_charge: '2026-11-14', categorie_id: 1, categorie_nom: 'Transport', libelle: 'Péage autoroute', montant_ht: 5, taux_tva: 0, montant_tva: 0, timbre: 0, montant_ttc: 5, statut: 'BROUILLON', a_justificatif: false },
]
const LIST = { charges: CHARGES, total_engage: 169, total_paye: 119, a_approuver: 1, seuil_approbation: 500 }
const COMPTES = { comptes: [{ id: 2, code: 'CAISSE', nom: 'Caisse principale', type: 'CAISSE', actif: true }, { id: 3, code: 'BIAT', nom: 'BIAT', type: 'BANQUE', actif: true }] }
const base = {
  'GET /api/charges': LIST,
  'GET /api/charges/categories': CATS,
  'GET /api/tresorerie/comptes': COMPTES,
  'GET /api/of': [{ id: 7, numero: 'OF-0007', produit_nom: 'Axe transmission', statut: 'IN_PROGRESS' }],
  'GET /api/machines': [{ id: 1, code: 'MCH-0001', nom: 'Tour CNC', statut: 'OPERATIONNELLE' }],
}

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

function page(role = 'ADMIN') {
  localStorage.setItem('token', 't')
  localStorage.setItem('role', role)
  return renderWithProviders(<AuthProvider><ExpensesPage /></AuthProvider>)
}
const dlg = () => within(screen.getByRole('dialog'))
// jest-dom collapses whitespace in the element text, so the expected amount must be collapsed too.
const tnd = (n: number) => money(n).replace(/\s/g, ' ')

test('lists expenses with totals in TND and translated statuses', async () => {
  mockApi(base)
  page()
  await screen.findByText('Gasoil camion')
  const table = within(screen.getByRole('table'))
  expect(table.getByText('Gasoil camion')).toBeInTheDocument()
  expect(table.getByText('Payée')).toBeInTheDocument()
  expect(table.getByText('À approuver')).toBeInTheDocument()
  expect(screen.getByTestId('kpi-engaged')).toHaveTextContent(tnd(169))
  expect(screen.getByTestId('kpi-paid')).toHaveTextContent(tnd(119))
  expect(screen.getByTestId('kpi-toApprove')).toHaveTextContent('1')
})

test('a new expense needs a category and a description; the body carries only the filled fields', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/charges': { id: 9, numero: 'DEP-2026-0005', statut: 'APPROUVEE' } })
  page()
  await screen.findByText('Gasoil camion')
  await u.click(screen.getByRole('button', { name: 'Nouvelle charge' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Choisissez une catégorie.')).toBeInTheDocument()
  expect(dlg().getByText('Libellé obligatoire (3 caractères minimum).')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)

  await u.click(dlg().getByLabelText('Catégorie'))
  await u.click(await screen.findByRole('option', { name: 'Sous-traitance' }))
  await u.type(dlg().getByLabelText('Libellé'), 'Peinture pièces')
  await u.type(dlg().getByLabelText('Montant HT'), '200')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ categorie_id: 2, date_charge: isoToday(), libelle: 'Peinture pièces', montant_ht: 200, taux_tva: 19, timbre: 0, soumettre: true })
})
test('a receipt that is not an image or a PDF is refused before anything is sent', async () => {
  const u = userEvent.setup({ applyAccept: false }) // a drag-and-drop or a renamed file bypasses the picker's accept filter
  const calls = mockApi({ ...base, 'POST /api/charges': { id: 9, numero: 'DEP-2026-0005', statut: 'APPROUVEE' } })
  page()
  await screen.findByText('Gasoil camion')
  await u.click(screen.getByRole('button', { name: 'Nouvelle charge' }))
  await u.click(dlg().getByLabelText('Catégorie'))
  await u.click(await screen.findByRole('option', { name: 'Sous-traitance' }))
  await u.type(dlg().getByLabelText('Libellé'), 'Peinture pièces')
  await u.type(dlg().getByLabelText('Montant HT'), '200')
  await u.upload(dlg().getByLabelText(/Justificatif/), new File(['<script>alert(1)</script>'], 'recu.html', { type: 'text/html' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le justificatif doit être une image (PNG, JPEG, WebP, GIF) ou un PDF.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})

test('the draft button saves with soumettre=false and the live TTC preview uses TND', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/charges': { id: 9, numero: 'DEP-2026-0005', statut: 'BROUILLON' } })
  page()
  await screen.findByText('Gasoil camion')
  await u.click(screen.getByRole('button', { name: 'Nouvelle charge' }))
  await u.click(dlg().getByLabelText('Catégorie'))
  await u.click(await screen.findByRole('option', { name: /Transport/ }))
  await u.type(dlg().getByLabelText('Libellé'), 'Carburant')
  await u.type(dlg().getByLabelText('Montant HT'), '100')
  expect(dlg().getByTestId('form-ttc')).toHaveTextContent(tnd(119))
  await u.click(dlg().getByRole('button', { name: 'Brouillon' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ categorie_id: 1, libelle: 'Carburant', montant_ht: 100, soumettre: false })
})

test('a manager can pay at creation; the account list follows the payment mode', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/charges': { id: 9, numero: 'DEP-2026-0005', statut: 'APPROUVEE' } })
  page('MANAGER')
  await screen.findByText('Gasoil camion')
  await u.click(screen.getByRole('button', { name: 'Nouvelle charge' }))
  await u.click(dlg().getByLabelText('Catégorie'))
  await u.click(await screen.findByRole('option', { name: /Transport/ }))
  await u.type(dlg().getByLabelText('Libellé'), 'Carburant')
  await u.type(dlg().getByLabelText('Montant HT'), '40')
  await u.click(dlg().getByLabelText('Payée maintenant ?'))
  await u.click(await screen.findByRole('option', { name: 'Espèces' }))
  await u.click(dlg().getByLabelText('Compte'))
  expect(await screen.findByRole('option', { name: 'Caisse principale' })).toBeInTheDocument()
  expect(screen.queryByRole('option', { name: 'BIAT' })).not.toBeInTheDocument()
  await u.click(screen.getByRole('option', { name: 'Caisse principale' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ payer_mode: 'ESPECES', compte_id: 2, soumettre: true })
})

test('an approved expense is paid from its drawer with mode, account and date', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/charges/3/payer': { ...CHARGES[2], statut: 'PAYEE' } })
  page('FINANCE')
  await u.click(await screen.findByText('Livraison acier'))
  await u.click(await dlg().findByRole('button', { name: 'Payer' }))
  await u.click(dlg().getByLabelText('Mode'))
  await u.click(await screen.findByRole('option', { name: 'Espèces' }))
  await u.click(dlg().getByLabelText('Compte'))
  await u.click(await screen.findByRole('option', { name: 'Caisse principale' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le paiement' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ mode: 'ESPECES', compte_id: 2, date_paiement: isoToday() })
})

test('paying fees with a withholding sends its nature and rate', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/charges/3/payer': { ...CHARGES[2], statut: 'PAYEE' } })
  page('FINANCE')
  await u.click(await screen.findByText('Livraison acier'))
  await u.click(await dlg().findByRole('button', { name: 'Payer' }))
  await u.click(dlg().getByLabelText('Retenue à la source'))
  await u.click(await screen.findByRole('option', { name: 'Honoraires, commissions' }))
  await u.type(dlg().getByLabelText('Taux de retenue (%)'), '10')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le paiement' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ mode: 'VIREMENT', date_paiement: isoToday(), retenue_nature: 'HONORAIRES', retenue_taux: 10 })
})

test('a manager refuses a pending expense only with a reason', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/charges/2/decision': { id: 2, statut: 'REJETEE' } })
  page('MANAGER')
  await u.click(await screen.findByText('Traitement thermique'))
  await u.click(await dlg().findByRole('button', { name: 'Refuser' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer le refus' }))
  expect(await dlg().findByText('Motif obligatoire (3 caractères minimum).')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(dlg().getByLabelText('Motif'), 'Facture non conforme')
  await u.click(dlg().getByRole('button', { name: 'Confirmer le refus' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ approuver: false, motif: 'Facture non conforme' })
})

test('cancelling asks for a reason and an in-page confirmation, then shows the server refusal', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/charges/1/annuler': () => fail(409, 'Période clôturée jusqu’au 2026-10-31') })
  page('ADMIN')
  await u.click(await screen.findByText('Gasoil camion'))
  await u.click(await dlg().findByRole('button', { name: 'Annuler la charge' }))
  expect(dlg().getByText(/contrepassée en trésorerie/)).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(dlg().getByLabelText('Motif'), 'Erreur de saisie')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Période clôturée jusqu’au 2026-10-31')
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ motif: 'Erreur de saisie' })
})

test('roles only see the actions the router allows', async () => {
  const u = userEvent.setup()
  mockApi(base)
  page('SUPERVISOR')
  await u.click(await screen.findByText('Traitement thermique'))
  await dlg().findByText('Traitement thermique')
  expect(dlg().queryByRole('button', { name: 'Approuver' })).not.toBeInTheDocument()
  expect(dlg().queryByRole('button', { name: 'Refuser' })).not.toBeInTheDocument()
  expect(dlg().queryByRole('button', { name: 'Annuler la charge' })).not.toBeInTheDocument()
  await u.keyboard('{Escape}')
  await u.click(await screen.findByText('Livraison acier'))
  await dlg().findByText(/Tour CNC/)
  expect(dlg().queryByRole('button', { name: 'Payer' })).not.toBeInTheDocument()
})

test('a draft can be submitted from its drawer', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/charges/4/soumettre': { id: 4, statut: 'APPROUVEE' } })
  page('CHEF_ATELIER')
  await u.click(await screen.findByText('Péage autoroute'))
  await u.click(await dlg().findByRole('button', { name: 'Soumettre' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.url).toBe('/api/charges/4/soumettre')
})

test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/charges': () => fail(403, 'Accès refusé') })
  page('OPERATEUR')
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

const RECS = [
  { id: 1, libelle: 'Loyer atelier', categorie_id: 1, categorie_nom: 'Transport', fournisseur_nom: 'SCI Sud', montant_ht: 1000, taux_tva: 19, timbre: 0, montant_ttc: 1190,
    jour_echeance: 5, periodicite: 1, mois_debut: '2026-01', mois_fin: null, actif: true, prochaine_periode: isoToday().slice(0, 7) },
  { id: 2, libelle: 'Assurance multirisque', categorie_id: 1, categorie_nom: 'Transport', montant_ht: 600, taux_tva: 0, timbre: 0, montant_ttc: 600,
    jour_echeance: 10, periodicite: 3, mois_debut: '2026-02', mois_fin: null, actif: true, prochaine_periode: '2027-02' },
]

test('fixed charges: list with frequency, change the frequency of one, generate the month', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/charges/recurrentes/liste': RECS, 'PUT /api/charges/recurrentes/2': { id: 2 },
    'POST /api/charges/recurrentes/generer': { creees: ['DEP-2026-0010'] } })
  page()
  await screen.findByText('Gasoil camion')
  await u.click(screen.getByRole('button', { name: 'Charges fixes' }))
  const card = within(await dlg().findByTestId('rec-2'))
  expect(card.getByText(/Trimestrielle/)).toBeInTheDocument()
  expect(card.getByText('Prochaine : 02/2027')).toBeInTheDocument()

  await u.click(dlg().getByRole('button', { name: 'Modifier Assurance multirisque' }))
  await u.click(dlg().getByLabelText('Périodicité'))
  await u.click(await screen.findByRole('option', { name: 'Annuelle (12 mois)' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ libelle: 'Assurance multirisque', periodicite: 12, mois_debut: '2026-02', mois_fin: null, montant_ht: 600, jour_echeance: 10 })

  await u.click(await dlg().findByRole('button', { name: 'Générer' }))
  expect(await dlg().findByText(/DEP-2026-0010/)).toBeInTheDocument()
  expect(calls.find((c) => c.path === '/api/charges/recurrentes/generer')!.body).toEqual({ mois: isoToday().slice(0, 7) })
})

test('fixed charges: only managers can add or edit; finance can still generate', async () => {
  mockApi({ ...base, 'GET /api/charges/recurrentes/liste': RECS })
  page('FINANCE')
  await screen.findByText('Gasoil camion')
  await userEvent.setup().click(screen.getByRole('button', { name: 'Charges fixes' }))
  await dlg().findByTestId('rec-1')
  expect(dlg().queryByRole('button', { name: /Modifier/ })).toBeNull()
  expect(dlg().queryByRole('button', { name: 'Ajouter' })).toBeNull()
  expect(dlg().getByRole('button', { name: 'Générer' })).toBeInTheDocument()
})
