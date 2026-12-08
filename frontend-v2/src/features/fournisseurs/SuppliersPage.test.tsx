import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { SuppliersPage } from './SuppliersPage'

const SUPPLIERS = [
  { id: 3, code: 'FOURN-001', nom: 'Aciers du Sahel', ville: 'Sfax', telephone: '74 111 111', statut: 'ACTIF', mode_reglement: 'Virement', delai_paiement_jours: 60, tva_defaut: 19, soumis_retenue: true, taux_retenue: 1.5 },
  { id: 4, code: 'FOURN-002', nom: 'Bronze Import', ville: 'Tunis', statut: 'INACTIF' },
]
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')
const dlg = () => within(screen.getByRole('dialog'))

test('lists suppliers with translated status', async () => {
  mockApi({ 'GET /api/fournisseurs': SUPPLIERS })
  renderWithProviders(<SuppliersPage />)
  expect(await screen.findByText('Aciers du Sahel')).toBeInTheDocument()
  expect(screen.getByText('Actif')).toBeInTheDocument()
  expect(screen.getByText('Inactif')).toBeInTheDocument()
  expect(screen.getByText('60 jours')).toBeInTheDocument()
})
test('status filter is a dropdown', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/fournisseurs': SUPPLIERS })
  renderWithProviders(<SuppliersPage />)
  await screen.findByText('Aciers du Sahel')
  await u.click(screen.getByLabelText('Filtrer par statut'))
  await u.click(screen.getByRole('option', { name: 'Inactif' }))
  expect(bodyRows()).toHaveLength(1)
})
test('a new supplier posts only the filled fields and refreshes', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/fournisseurs': SUPPLIERS, 'POST /api/fournisseurs': { id: 9 } })
  renderWithProviders(<SuppliersPage />)
  await screen.findByText('Aciers du Sahel')
  await u.click(screen.getByRole('button', { name: 'Nouveau fournisseur' }))
  await u.type(dlg().getByLabelText('Nom'), 'Visserie Nord')
  await u.click(dlg().getByLabelText('Ville'))
  await u.click(screen.getByRole('option', { name: 'Sfax' }))
  await u.click(dlg().getByLabelText('Délai de paiement'))
  await u.click(screen.getByRole('option', { name: '45 jours' }))
  await u.click(dlg().getByLabelText('Retenue à la source sur nos paiements'))
  await u.type(dlg().getByLabelText('Taux de retenue (%)'), '1,5')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ nom: 'Visserie Nord', ville: 'Sfax', pays: 'Tunisie', statut: 'ACTIF', delai_paiement_jours: 45, soumis_retenue: true, taux_retenue: 1.5 })
  await waitFor(() => expect(calls.filter((c) => c.method === 'GET' && c.path === '/api/fournisseurs').length).toBeGreaterThanOrEqual(2))
})
test('the name is required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/fournisseurs': SUPPLIERS })
  renderWithProviders(<SuppliersPage />)
  await screen.findByText('Aciers du Sahel')
  await u.click(screen.getByRole('button', { name: 'Nouveau fournisseur' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le nom est requis')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('editing prefills, and a cleared payment term is sent as null so the default applies', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/fournisseurs': SUPPLIERS, 'PUT /api/fournisseurs/3': { message: 'ok' } })
  renderWithProviders(<SuppliersPage />)
  await u.click(await screen.findByText('Aciers du Sahel'))
  expect(dlg().getByLabelText('Nom')).toHaveValue('Aciers du Sahel')
  expect(dlg().getByLabelText('Délai de paiement')).toHaveValue('60 jours')
  await u.click(within(dlg().getByLabelText('Délai de paiement').parentElement!).getByRole('button', { name: 'Effacer' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ nom: 'Aciers du Sahel', delai_paiement_jours: null, taux_retenue: 1.5, soumis_retenue: true, nature_retenue: null })
})
test('deleting asks first; when documents are linked the refusal is shown and a forced delete is offered', async () => {
  const u = userEvent.setup()
  let n = 0
  const calls = mockApi({ 'GET /api/fournisseurs': SUPPLIERS, 'DELETE /api/fournisseurs/3': () => (++n === 1 ? fail(409, '2 bons de commande liés') : { ok: true }) })
  renderWithProviders(<SuppliersPage />)
  await u.click(await screen.findByText('Aciers du Sahel'))
  await u.click(dlg().getByRole('button', { name: 'Supprimer' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(dlg().getByRole('button', { name: 'Confirmer la suppression' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('2 bons de commande liés')
  await u.click(dlg().getByRole('button', { name: 'Supprimer quand même' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2))
  expect(calls.filter((c) => c.method === 'DELETE')[1].url).toContain('force=true')
})
test('403 explains the missing access', async () => {
  mockApi({ 'GET /api/fournisseurs': () => fail(403, 'Accès refusé') })
  renderWithProviders(<SuppliersPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
