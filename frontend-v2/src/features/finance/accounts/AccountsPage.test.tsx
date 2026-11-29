import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { isoToday } from '../../../lib/dates'
import { money } from '../../../lib/format'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import type { Compte } from './api'
import { AccountsPage } from './AccountsPage'

/** testing-library normalises whitespace in rendered text; Intl's narrow no-break space must match. */
const amt = (n: number) => money(n).replace(/\s/g, ' ')


const COMPTES: Compte[] = [
  { id: 1, code: 'BIAT-SFX', nom: 'BIAT agence Sfax', type: 'BANQUE', banque_id: 1, banque_nom: 'BIAT', rib: '08 123 456', solde_initial: 5000, date_ouverture: '2026-01-01', par_defaut: true, actif: true, solde: 12345.5, non_rapproches: 3, dernier_arrete: null },
  { id: 2, code: 'CAISSE-ATL', nom: 'Caisse atelier', type: 'CAISSE', banque_id: null, banque_nom: null, rib: null, solde_initial: 500, date_ouverture: '2026-01-01', par_defaut: true, actif: true, solde: 320, non_rapproches: 0, dernier_arrete: '2026-11-20' },
  { id: 3, code: 'STB-OLD', nom: 'STB ancienne', type: 'BANQUE', banque_id: 2, banque_nom: 'STB', rib: null, solde_initial: 0, date_ouverture: '2025-01-01', par_defaut: false, actif: false, solde: -50, non_rapproches: 0, dernier_arrete: null },
]
const LIST = { comptes: COMPTES, total_caisse: 320, total_banque: 12295.5, total: 12615.5, periode_cloturee_au: null }
const BANQUES = [{ id: 1, code: 'BIAT', nom: 'BIAT', actif: true }, { id: 2, code: 'STB', nom: 'STB', actif: true }]
const VIRS = [{ id: 5, numero: 'VI-2026-0001', type: 'VERSEMENT', compte_source_id: 2, compte_dest_id: 1, montant: 150, date_virement: '2026-11-20', reference: 'BORD-12', libelle: null, statut: 'VALIDE', source_nom: 'Caisse atelier', dest_nom: 'BIAT agence Sfax' }]
const RELEVE = (id: number) => ({ compte: COMPTES[id - 1], du: '2026-01-01', au: '2026-11-28', solde_ouverture: 5000, total_entrees: 0, total_sorties: 0, solde_cloture: 5000, mouvements: [] })
const base = {
  'GET /api/tresorerie/comptes': LIST,
  'GET /api/tresorerie/banques': BANQUES,
  'GET /api/tresorerie/virements': VIRS,
  'GET /api/tresorerie/comptes/1/releve': RELEVE(1),
  'GET /api/tresorerie/comptes/2/releve': RELEVE(2),
  'GET /api/tresorerie/arretes': [],
  'GET /api/tresorerie/comptes/1/rapprochement': { lignes_non_rapprochees: [], mouvements_non_rapproches: [], dernier_releve: null },
}
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 't')
  localStorage.setItem('role', 'ADMIN')
})
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))
const page = () => renderWithProviders(<AuthProvider><AccountsPage /></AuthProvider>)

test('lists the accounts with their balances and the totals', async () => {
  mockApi(base)
  page()
  expect(await screen.findByText('BIAT agence Sfax')).toBeInTheDocument()
  expect(screen.getAllByText(amt(12345.5)).length).toBeGreaterThan(0)
  expect(screen.getByText(amt(12615.5))).toBeInTheDocument()
  expect(screen.getByText('Inactif')).toBeInTheDocument()
})

test('the type facet keeps only the cash accounts', async () => {
  const u = userEvent.setup()
  mockApi(base)
  page()
  await screen.findByText('BIAT agence Sfax')
  await u.click(screen.getByLabelText('Type de compte'))
  await u.click(await screen.findByRole('option', { name: 'Caisse' }))
  expect(screen.queryByText('BIAT agence Sfax')).not.toBeInTheDocument()
  expect(screen.getByText('Caisse atelier')).toBeInTheDocument()
})

test('a new account posts its fields; code and name are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/comptes': { id: 9 } })
  page()
  await screen.findByText('BIAT agence Sfax')
  await u.click(screen.getByRole('button', { name: 'Nouveau compte' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le code et le nom sont obligatoires.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(dlg().getByLabelText('Code'), 'BIAT-TNS')
  await u.type(dlg().getByLabelText('Nom'), 'BIAT agence Tunis')
  await u.click(dlg().getByLabelText('Banque'))
  await u.click(await screen.findByRole('option', { name: 'BIAT' }))
  await u.type(dlg().getByLabelText('RIB'), '08 999')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    code: 'BIAT-TNS', nom: 'BIAT agence Tunis', type: 'BANQUE', banque_id: 1, rib: '08 999',
    solde_initial: 0, date_ouverture: isoToday(), par_defaut: false, actif: true,
  })
})

test('deactivating needs an in-page confirmation and keeps the other fields', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/tresorerie/comptes/1': { ok: true } })
  page()
  await u.click(await screen.findByText('BIAT agence Sfax'))
  await u.click(await dlg().findByRole('tab', { name: 'Informations' }))
  await u.click(dlg().getByRole('button', { name: 'Désactiver le compte' }))
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer la désactivation' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
    code: 'BIAT-SFX', nom: 'BIAT agence Sfax', type: 'BANQUE', banque_id: 1, rib: '08 123 456',
    solde_initial: 5000, date_ouverture: '2026-01-01', par_defaut: true, actif: false,
  })
})

test('a 403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/tresorerie/comptes': () => fail(403, 'Accès refusé') })
  page()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('a transfer posts accounts, amount and date; a server refusal is shown', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/virements': () => fail(409, 'La caisse n’a que 320 TND au 2026-11-28') })
  page()
  await screen.findByText('BIAT agence Sfax')
  await u.click(screen.getByRole('button', { name: 'Virement / versement' }))
  await u.type(dlg().getByLabelText('Montant (TND)'), '150')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer le virement' }))
  expect(await dlg().findByText('La caisse n’a que 320 TND au 2026-11-28')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ compte_source_id: 2, compte_dest_id: 1, montant: 150, date_virement: isoToday() })
})

test('cancelling a transfer asks for a reason first', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/tresorerie/virements/5/annuler': { ok: true } })
  page()
  await u.click(await screen.findByRole('tab', { name: 'Virements internes' }))
  await u.click(await screen.findByText('VI-2026-0001'))
  await u.click(await dlg().findByRole('button', { name: 'Annuler le virement' }))
  await u.type(dlg().getByLabelText('Motif (obligatoire)'), 'Er')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  expect(await dlg().findByText('Le motif doit faire au moins 3 caractères.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.clear(dlg().getByLabelText('Motif (obligatoire)'))
  await u.type(dlg().getByLabelText('Motif (obligatoire)'), 'Montant erroné')
  await u.click(dlg().getByRole('button', { name: 'Confirmer l’annulation' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ motif: 'Montant erroné' })
})

test('only an administrator can close a period, after a confirmation', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/tresorerie/periode': { cloturee_au: '2026-10-31' } })
  page()
  await screen.findByText('BIAT agence Sfax')
  fireEvent.change(screen.getByLabelText('Clôturer jusqu’au'), { target: { value: '2026-10-31' } })
  await u.click(screen.getByRole('button', { name: 'Clôturer' }))
  await u.click(screen.getByRole('button', { name: 'Confirmer la clôture' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ jusqu_au: '2026-10-31' })
})
