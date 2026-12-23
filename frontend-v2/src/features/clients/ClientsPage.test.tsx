import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { ClientsPage } from './ClientsPage'

const CLIENTS = [
  { id: 5, code: 'C001', nom: 'Delta Mécanique', ville: 'Sfax', telephone: '74 000 000', mode_reglement: 'Virement', delai_paiement_jours: 30, plafond_credit: 5000, actif: true, pays: 'Tunisie', soumis_retenue: false },
  { id: 6, code: 'C002', nom: 'Tunisie Câbles', ville: 'Tunis', mode_reglement: 'Chèque', delai_paiement_jours: null, plafond_credit: null, actif: true, pays: 'Tunisie', soumis_retenue: true },
]
const DETAIL5 = { ...CLIENTS[0], notes: 'Paie à 30 jours fin de mois', parametres_custom: { a: '1' } }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

test('lists customers from the API', async () => {
  mockApi({ 'GET /api/clients': CLIENTS })
  renderWithProviders(<ClientsPage />)
  expect(await screen.findByText('Delta Mécanique')).toBeInTheDocument()
  expect(screen.getByText('Tunisie Câbles')).toBeInTheDocument()
  expect(screen.getByText('30 jours')).toBeInTheDocument()
})
test('city facet is a dropdown built from the data', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/clients': CLIENTS })
  renderWithProviders(<ClientsPage />)
  await screen.findByText('Delta Mécanique')
  await u.click(screen.getByLabelText('Filtrer par ville'))
  await u.click(screen.getByRole('option', { name: 'Tunis' }))
  expect(bodyRows().length).toBe(1)
})
test('new customer: name is required, nothing is posted without it', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/clients': CLIENTS, 'GET /api/clients/next-code': { code: 'C003' } })
  renderWithProviders(<ClientsPage />)
  await screen.findByText('Delta Mécanique')
  await u.click(screen.getByRole('button', { name: 'Nouveau client' }))
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByText('Le nom est requis')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('new customer posts the exact API body, then closes and refreshes the list', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/clients': CLIENTS,
    'GET /api/clients/next-code': { code: 'C003' },
    'POST /api/clients': { id: 7, code: 'C003', message: 'ok' },
  })
  renderWithProviders(<ClientsPage />)
  await screen.findByText('Delta Mécanique')
  await u.click(screen.getByRole('button', { name: 'Nouveau client' }))
  await u.type(screen.getByLabelText('Nom'), 'ACME')
  await u.click(screen.getByLabelText('Ville'))
  await u.click(screen.getByRole('option', { name: 'Sfax' }))
  await u.click(screen.getByLabelText('Mode de règlement'))
  await u.click(screen.getByRole('option', { name: 'Virement' }))
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const post = calls.find((c) => c.method === 'POST')!
  expect(post.body).toEqual({
    nom: 'ACME', contact: null, matricule_fiscal: null, adresse: null, ville: 'Sfax', pays: 'Tunisie', telephone: null,
    email: null, mode_reglement: 'Virement', notes: null, plafond_credit: null, soumis_retenue: false, delai_paiement_jours: null,
    regime_tva: 'ASSUJETTI', attestation_numero: null, attestation_date_fin: null, taux_retenue: null, retenue_tva: false, compte_comptable: null,
    tva_defaut: null, modele_facture_id: null,
  })
  await waitFor(() => expect(calls.filter((c) => c.method === 'GET' && c.path === '/api/clients').length).toBeGreaterThanOrEqual(2))
})
test('a server error is shown in the drawer and the drawer stays open', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/clients': CLIENTS, 'GET /api/clients/next-code': { code: 'C003' }, 'POST /api/clients': () => fail(400, 'Plafond de crédit invalide') })
  renderWithProviders(<ClientsPage />)
  await screen.findByText('Delta Mécanique')
  await u.click(screen.getByRole('button', { name: 'Nouveau client' }))
  await u.type(screen.getByLabelText('Nom'), 'ACME')
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Plafond de crédit invalide')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})
test('editing prefills the form and sends a PUT with the changes', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/clients': CLIENTS, 'GET /api/clients/5': DETAIL5, 'PUT /api/clients/5': { ok: true } })
  renderWithProviders(<ClientsPage />)
  await u.click(await screen.findByRole('button', { name: 'Modifier Delta Mécanique' }))
  expect(await screen.findByLabelText('Nom')).toHaveValue('Delta Mécanique')
  expect(calls.some((c) => c.method === 'GET' && c.path === '/api/clients/5')).toBe(true)   // the form loads the full record
  expect(screen.getByLabelText('Notes')).toHaveValue('Paie à 30 jours fin de mois')        // a field the list no longer carries
  expect(screen.getByLabelText('Délai de paiement')).toHaveValue('30 jours')
  await u.clear(screen.getByLabelText('Téléphone'))
  await u.type(screen.getByLabelText('Téléphone'), '99 999 999')
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ nom: 'Delta Mécanique', telephone: '99 999 999', delai_paiement_jours: 30, plafond_credit: 5000, notes: 'Paie à 30 jours fin de mois' })
})
test('deactivating asks for confirmation and surfaces the server message', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/clients': CLIENTS, 'GET /api/clients/5': DETAIL5, 'DELETE /api/clients/5': () => fail(400, 'Client lié à 2 OFs actifs — impossible de désactiver') })
  renderWithProviders(<ClientsPage />)
  await u.click(await screen.findByRole('button', { name: 'Modifier Delta Mécanique' }))
  await u.click(await screen.findByRole('button', { name: 'Désactiver' }))
  expect(screen.getByText('Désactiver ce client ? Il disparaîtra des listes.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.type(screen.getByLabelText('Motif (facultatif)'), 'doublon')
  await u.click(screen.getByRole('button', { name: 'Confirmer la désactivation' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Client lié à 2 OFs actifs')
  expect(calls.find((c) => c.method === 'DELETE')!.body).toEqual({ reason: 'doublon' })
})
test('a 403 explains the missing access instead of showing a blank page', async () => {
  mockApi({ 'GET /api/clients': () => fail(403, 'Accès refusé') })
  renderWithProviders(<ClientsPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
test('other load errors offer a retry', async () => {
  const u = userEvent.setup()
  let n = 0
  mockApi({ 'GET /api/clients': () => (++n < 2 ? fail(500, 'boom') : CLIENTS) })
  renderWithProviders(<ClientsPage />)
  expect(await screen.findByText('Impossible de charger les données.', {})).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(await screen.findByText('Delta Mécanique')).toBeInTheDocument()
})

test('a customer in VAT suspension needs its certificate number', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/clients': CLIENTS, 'GET /api/clients/next-code': { code: 'C003' }, 'POST /api/clients': { id: 9 } })
  renderWithProviders(<ClientsPage />)
  await u.click(await screen.findByRole('button', { name: 'Nouveau client' }))
  await u.type(screen.getByLabelText('Nom'), 'Exportateur SA')
  await u.selectOptions(screen.getByLabelText('Régime TVA'), 'SUSPENSION')
  expect(screen.getByLabelText("N° d'attestation")).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("numéro de l'attestation est obligatoire")
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})

test('deactivating a customer cannot be confirmed twice', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/clients': CLIENTS, 'GET /api/clients/5': DETAIL5, 'DELETE /api/clients/5': () => new Promise(() => {}) })
  renderWithProviders(<ClientsPage />)
  await u.click(await screen.findByRole('button', { name: 'Modifier Delta Mécanique' }))
  await u.click(await screen.findByRole('button', { name: 'Désactiver' }))
  const ok = screen.getByRole('button', { name: 'Confirmer la désactivation' })
  await u.click(ok)
  await waitFor(() => expect(ok).toBeDisabled())
  expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)
})
