import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { isoToday } from '../../../lib/dates'
import { money } from '../../../lib/format'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { AccountDrawer } from './AccountDrawer'
import type { Compte, Mouvement } from './api'

/** testing-library normalises whitespace in rendered text; Intl's narrow no-break space must match. */
const amt = (n: number) => money(n).replace(/\s/g, ' ')


const BANK: Compte = { id: 1, code: 'BIAT-SFX', nom: 'BIAT agence Sfax', type: 'BANQUE', banque_id: 1, banque_nom: 'BIAT', rib: '08 123 456', solde_initial: 5000, date_ouverture: '2026-01-01', par_defaut: true, actif: true, solde: 6500, non_rapproches: 1, dernier_arrete: null }
const CASH: Compte = { id: 2, code: 'CAISSE-ATL', nom: 'Caisse atelier', type: 'CAISSE', banque_id: null, banque_nom: null, rib: null, solde_initial: 500, date_ouverture: '2026-01-01', par_defaut: true, actif: true, solde: 320, non_rapproches: 0, dernier_arrete: null }
const MVTS: Mouvement[] = [
  { id: 10, compte_id: 1, date_mvt: '2026-11-02', sens: 'ENTREE', montant: 2000, libelle: 'Règlement client VIREMENT', tiers: 'Alpha SA', reference: 'ENC-0001', categorie: 'REGLEMENT_CLIENT', source_type: 'ENC', source_id: 3, nature: 'ORIG', contrepasse_de: null, rapproche: false, date_rapprochement: null, solde: 7000, lien_releve: 0 },
  { id: 11, compte_id: 1, date_mvt: '2026-11-10', sens: 'SORTIE', montant: 500, libelle: 'Frais de tenue de compte', tiers: null, reference: null, categorie: 'FRAIS_BANCAIRES', source_type: 'MAN', source_id: 11, nature: 'ORIG', contrepasse_de: null, rapproche: true, date_rapprochement: '2026-11-10', solde: 6500, lien_releve: 1 },
]
const releve = (c: Compte, mouvements: Mouvement[] = []) => ({ compte: c, du: '2026-01-01', au: '2026-11-28', solde_ouverture: 5000, total_entrees: 2000, total_sorties: 500, solde_cloture: 6500, mouvements })
const base = {
  'GET /api/tresorerie/comptes/1/releve': releve(BANK, MVTS),
  'GET /api/tresorerie/comptes/2/releve': releve(CASH),
  'GET /api/tresorerie/banques': [{ id: 1, code: 'BIAT', nom: 'BIAT', actif: true }],
  'GET /api/tresorerie/arretes': [],
  'GET /api/tresorerie/comptes/1/rapprochement': { lignes_non_rapprochees: [], mouvements_non_rapproches: [], dernier_releve: null },
}
const COMPTES: Compte[] = [BANK, CASH]
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

const drawer = (compte: typeof BANK | typeof CASH) =>
  renderWithProviders(<AccountDrawer open onOpenChange={() => {}} compte={compte} comptes={COMPTES} role="ADMIN" />)
const tab = (u: ReturnType<typeof userEvent.setup>, name: string) => u.click(screen.getByRole('tab', { name }))

test('the ledger shows each movement with its running balance', async () => {
  mockApi(base)
  drawer(BANK)
  expect(await screen.findByText('Règlement client VIREMENT')).toBeInTheDocument()
  expect(screen.getAllByText(amt(7000)).length).toBeGreaterThan(0)
  expect(screen.getAllByText(amt(6500)).length).toBeGreaterThan(0)
})

test('ticking a movement as reconciled sends the flag', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/tresorerie/mouvements/10/rapprocher': { ok: true } })
  drawer(BANK)
  await screen.findByText('Règlement client VIREMENT')
  await u.click(screen.getAllByLabelText('Rapproché avec le relevé')[0])
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ rapproche: true })
})

test('a manual movement posts its fields; amount and label are checked first', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/mouvements': { id: 12 } })
  drawer(BANK)
  await screen.findByText('Règlement client VIREMENT')
  await u.click(screen.getByRole('button', { name: 'Nouveau mouvement' }))
  await u.click(screen.getByRole('button', { name: 'Enregistrer le mouvement' }))
  expect(await screen.findByText('Le montant doit être supérieur à 0.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(screen.getByLabelText('Montant (TND)'), '12.5')
  await u.type(screen.getByLabelText('Libellé'), 'Frais tenue de compte')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le mouvement' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    compte_id: 1, date_mvt: isoToday(), sens: 'SORTIE', categorie: 'FRAIS_BANCAIRES', montant: 12.5, libelle: 'Frais tenue de compte',
  })
})

test('reversing a manual movement needs a reason', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/mouvements/11/annuler': { ok: true } })
  drawer(BANK)
  await screen.findByText('Frais de tenue de compte')
  await u.click(screen.getByRole('button', { name: 'Contrepasser' }))
  await u.type(screen.getByLabelText('Motif (obligatoire)'), 'ab')
  await u.click(screen.getByRole('button', { name: 'Confirmer la contrepassation' }))
  expect(await screen.findByText('Le motif doit faire au moins 3 caractères.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(screen.getByLabelText('Motif (obligatoire)'), 'c en double')
  await u.click(screen.getByRole('button', { name: 'Confirmer la contrepassation' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ motif: 'abc en double' })
})

test('a cash count with a difference needs a justification, then posts the notes', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/arretes': { id: 3, numero: 'AC-2026-0001', solde_theorique: 320, montant_compte: 300, ecart: -20 } })
  drawer(CASH)
  await screen.findByText('Caisse atelier')
  await tab(u, 'Arrêtés de caisse')
  await u.type(screen.getByLabelText('20 DT'), '15')
  expect(screen.getByLabelText('Total compté (TND)')).toHaveValue('300.000')
  await u.click(screen.getByRole('button', { name: 'Arrêter la caisse' }))
  expect(await screen.findByText('Justification obligatoire en cas d’écart.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(screen.getByLabelText('Justification (obligatoire en cas d’écart)'), 'Erreur de rendu')
  await u.click(screen.getByRole('button', { name: 'Arrêter la caisse' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    compte_id: 2, montant_compte: 300, billetage: { '20': 15 }, justification: 'Erreur de rendu',
  })
})

test('a statement line is matched to the candidate movement with the same amount', async () => {
  const u = userEvent.setup()
  const line = { id: 77, compte_id: 1, date_operation: '2026-11-05', libelle: 'VIR RECU ALPHA', montant: 2000, mouvement_id: null, import_lot: 'lot' }
  const calls = mockApi({
    ...base,
    'GET /api/tresorerie/comptes/1/rapprochement': { lignes_non_rapprochees: [line], mouvements_non_rapproches: [MVTS[0]], dernier_releve: '2026-11-05' },
    'POST /api/tresorerie/rapprochement/match': { ok: true },
  })
  drawer(BANK)
  await tab(u, 'Rapprochement bancaire')
  await u.click(await screen.findByText('VIR RECU ALPHA'))
  await u.click(screen.getByRole('button', { name: 'Associer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ ligne_id: 77, mouvement_id: 10 })
})

test('a pasted statement is imported and the result is reported', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    ...base,
    'POST /api/tresorerie/comptes/1/releve-import': { importees: 1, doublons: 0, rapprochees: 1, lignes_non_rapprochees: [], mouvements_non_rapproches: [], dernier_releve: '2026-11-05' },
  })
  drawer(BANK)
  await tab(u, 'Rapprochement bancaire')
  await u.type(await screen.findByLabelText('Ou collez les lignes ici'), '2026-11-05;VIR RECU ALPHA;2000')
  await u.click(screen.getByRole('button', { name: 'Importer et rapprocher' }))
  expect(await screen.findByText('1 ligne importée, 1 rapprochée, 0 déjà importée.')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ csv: '2026-11-05;VIR RECU ALPHA;2000' })
})

test('a credit with no movement is recorded as the payment of the customer proposed', async () => {
  const u = userEvent.setup()
  const line = { id: 78, compte_id: 1, date_operation: '2026-11-06', libelle: 'VIR ZITOUNET F-12', montant: 1500, mouvement_id: null }
  const inv = (id: number, reste: number) => ({ id, numero: `F-${id}`, montant_ttc: reste, montant_paye: 0, reste })
  const calls = mockApi({
    ...base,
    'GET /api/clients': [{ id: 5, nom: 'Zitounet' }, { id: 6, nom: 'Autre' }],
    'GET /api/tresorerie/comptes/1/rapprochement': { lignes_non_rapprochees: [line], mouvements_non_rapproches: [], dernier_releve: '2026-11-06' },
    'GET /api/tresorerie/releve-lignes/78/pistes': { clients: [{ client_id: 5, nom: 'Zitounet', motif: 'NUMERO', score: 8, factures: [12] }], en_attente: [{ numero: 'ENC-1', methode: 'CHEQUE', reference: 'CH9', client: 'Zitounet' }] },
    'GET /api/encaissements/open-invoices': [inv(11, 900), inv(12, 1000)],
    'POST /api/tresorerie/releve-lignes/78/encaisser': { id: 1, numero: 'ENC-2026-009' },
  })
  drawer(BANK)
  await tab(u, 'Rapprochement bancaire')
  await u.click(await screen.findByText('VIR ZITOUNET F-12'))
  expect(await screen.findByText(/le numéro de sa facture est dans le libellé/)).toBeInTheDocument()
  expect(screen.getByText(/CH9/)).toBeInTheDocument()
  await screen.findByText('F-12')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le paiement et rapprocher' }))
  expect(await screen.findByText('Paiement ENC-2026-009 enregistré et rapproché.')).toBeInTheDocument()
  // the invoice named on the statement is paid first, the rest goes to the oldest
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ client_id: 5, affectations: [{ facture_id: 11, montant_affecte: 500 }, { facture_id: 12, montant_affecte: 1000 }] })
})
