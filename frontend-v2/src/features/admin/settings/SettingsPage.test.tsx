import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { SettingsPage } from './SettingsPage'


const BL = 'Créer le BL automatiquement à la création de l’OF'

// Shape of GET /api/settings: rows grouped by their `groupe`, with the typed value in `valeur_parsed`.
const GROUPED = {
  'Informations Société': [
    { id: 1, cle: 'societe_nom', valeur: 'SOFEM INDUSTRIES', valeur_parsed: 'SOFEM INDUSTRIES', type: 'string', groupe: 'Informations Société' },
    { id: 2, cle: 'societe_email', valeur: 'contact@sofem-tn.com', valeur_parsed: 'contact@sofem-tn.com', type: 'string', groupe: 'Informations Société' },
  ],
  Fiscalité: [
    { id: 3, cle: 'tva_rate', valeur: '13', valeur_parsed: 13, type: 'number', groupe: 'Fiscalité' },
    { id: 4, cle: 'fodec_rate', valeur: '1', valeur_parsed: 1, type: 'number', groupe: 'Fiscalité' },
  ],
  Produits: [{ id: 5, cle: 'produit_code_mode', valeur: 'AUTO', valeur_parsed: 'AUTO', type: 'select', groupe: 'Produits' }],
  workflow: [{ id: 6, cle: 'bl_auto_creation', valeur: 'true', valeur_parsed: true, type: 'boolean', groupe: 'workflow' }],
  Finance: [
    { id: 7, cle: 'periode_cloturee_au', valeur: '2025-10-31', valeur_parsed: '2025-10-31', type: 'text', groupe: 'Finance' },
    { id: 8, cle: 'delai_paiement_fournisseur_jours', valeur: '30', valeur_parsed: 30, type: 'number', groupe: 'Finance' },
  ],
}
const base = { 'GET /api/settings': GROUPED, 'GET /api/efacture/certificat': { configure: false }, 'GET /api/authz/approval-limits': { limits: [], enforced: {} }, 'GET /api/efacture/ttn': { configure: false } }

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 't')
  localStorage.setItem('role', 'ADMIN')
})
afterEach(() => vi.unstubAllGlobals())

const renderPage = () => renderWithProviders(<AuthProvider><SettingsPage /></AuthProvider>)
const save = () => screen.getByRole('button', { name: 'Enregistrer' })
const puts = (calls: { method: string; body: unknown }[]) => calls.filter((c) => c.method === 'PUT')

test('shows stored values in typed inputs, grouped in sections; nothing to save yet', async () => {
  mockApi(base)
  renderPage()
  expect(await screen.findByRole('heading', { name: 'Informations société' })).toBeInTheDocument()
  expect(screen.getByLabelText('Nom de la société')).toHaveValue('SOFEM INDUSTRIES')
  expect(screen.getByLabelText('TVA (%)')).toHaveValue(13)
  expect(screen.getByRole('switch', { name: BL })).toBeChecked()
  expect(screen.getByRole('combobox', { name: 'Mode de codification produit' })).toHaveValue('Automatique (SOFEM-XXX)')
  expect(save()).toBeDisabled()
  expect(screen.queryByLabelText('periode_cloturee_au')).not.toBeInTheDocument()
})

test('only the changed keys are sent, in the bulk shape', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/settings/bulk': { message: '2 paramètres mis à jour' } })
  renderPage()
  const tva = await screen.findByLabelText('TVA (%)')
  await u.clear(tva)
  await u.type(tva, '7')
  await u.click(screen.getByRole('switch', { name: BL }))
  expect(save()).toBeEnabled()
  await u.click(save())
  await waitFor(() => expect(puts(calls)).toHaveLength(1))
  expect(puts(calls)[0].body).toEqual({ settings: { tva_rate: 7, bl_auto_creation: false } })
})

test('cancel restores the stored values and sends nothing', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  renderPage()
  const tva = await screen.findByLabelText('TVA (%)')
  await u.clear(tva)
  await u.type(tva, '21')
  expect(save()).toBeEnabled()
  await u.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(screen.getByLabelText('TVA (%)')).toHaveValue(13)
  expect(save()).toBeDisabled()
  expect(puts(calls)).toHaveLength(0)
})

test('an enumeration is picked in a SmartSelect and sent as text', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/settings/bulk': { message: 'ok' } })
  renderPage()
  await u.click(await screen.findByLabelText('Mode de codification produit'))
  await u.click(await screen.findByRole('option', { name: 'Manuelle' }))
  await u.click(save())
  await waitFor(() => expect(puts(calls)).toHaveLength(1))
  expect(puts(calls)[0].body).toEqual({ settings: { produit_code_mode: 'MANUAL' } })
})

test('a key missing from the server shows its default and is created on save', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/settings/bulk': { message: 'ok' } })
  renderPage()
  const timbre = await screen.findByLabelText('Timbre fiscal (TND)')
  expect(timbre).toHaveValue(1)
  await u.clear(timbre)
  await u.type(timbre, '0.5')
  await u.click(save())
  await waitFor(() => expect(puts(calls)).toHaveLength(1))
  expect(puts(calls)[0].body).toEqual({ settings: { timbre_montant: 0.5 } })
})

test('an emptied number is refused before anything is sent', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  renderPage()
  await u.clear(await screen.findByLabelText('TVA (%)'))
  await u.click(save())
  expect(await screen.findByRole('alert')).toHaveTextContent('« TVA (%) » doit être un nombre.')
  expect(puts(calls)).toHaveLength(0)
})

test('success is confirmed and the form is clean again', async () => {
  const u = userEvent.setup()
  const server = structuredClone(GROUPED)
  mockApi({
    'GET /api/settings': () => server,
    'PUT /api/settings/bulk': (call: { body: unknown }) => {
      const s = (call.body as { settings: Record<string, unknown> }).settings
      if ('tva_rate' in s) (server.Fiscalité[0] as { valeur_parsed: unknown }).valeur_parsed = s.tva_rate
      return { message: 'ok' }
    },
  })
  renderPage()
  const tva = await screen.findByLabelText('TVA (%)')
  await u.clear(tva)
  await u.type(tva, '7')
  await u.click(save())
  expect(await screen.findByRole('status')).toHaveTextContent('Paramètres enregistrés.')
  await waitFor(() => expect(save()).toBeDisabled())
  expect(screen.getByLabelText('TVA (%)')).toHaveValue(7)
})

test('a refused save shows the server message and keeps the changes', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/settings/bulk': () => fail(500, 'Base de données indisponible') })
  renderPage()
  const tva = await screen.findByLabelText('TVA (%)')
  await u.clear(tva)
  await u.type(tva, '7')
  await u.click(save())
  expect(await screen.findByRole('alert')).toHaveTextContent('Base de données indisponible')
  expect(screen.getByLabelText('TVA (%)')).toHaveValue(7)
  expect(save()).toBeEnabled()
})

test('a non-admin sees the settings read-only, with no save action', async () => {
  localStorage.setItem('role', 'MANAGER')
  mockApi(base)
  renderPage()
  expect(screen.getByText('Lecture seule : seul un administrateur peut modifier les paramètres.')).toBeInTheDocument()
  expect(await screen.findByLabelText('TVA (%)')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
})

test('a stored key outside the known list is shown under its own group', async () => {
  mockApi({
    'GET /api/settings': { ...GROUPED, general: [{ id: 9, cle: 'app_name', valeur: 'SOFEM MES', valeur_parsed: 'SOFEM MES', type: 'string', groupe: 'general', label: 'Application Name' }] },
  })
  renderPage()
  expect(await screen.findByRole('heading', { name: 'Général' })).toBeInTheDocument()
  expect(screen.getByLabelText('Application Name')).toHaveValue('SOFEM MES')
})

test('403 on load explains the missing access', async () => {
  mockApi({ 'GET /api/settings': () => fail(403, 'Accès non autorisé') })
  renderPage()
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
