import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { TtnConnectionCard } from './TtnConnectionCard'

const CONF = { configure: true, environnement: 'TEST', url: 'http://test.ttn.tn/EfactService', login: 'sofem', matricule: null, modifie_le: '2026-12-12T10:00:00', modifie_par_nom: 'Admin SOFEM' }
afterEach(() => vi.unstubAllGlobals())

test('no connection: the admin enters environment, address, login and password', async () => {
  const u = userEvent.setup()
  let stored: unknown = { configure: false }
  const calls = mockApi({
    'GET /api/efacture/ttn': () => stored,
    'PUT /api/efacture/ttn': () => { stored = CONF; return CONF },
  })
  renderWithProviders(<TtnConnectionCard admin />)
  expect(await screen.findByTestId('ttn-none')).toHaveTextContent('déposés à la main')
  await u.type(screen.getByLabelText('Adresse du service'), 'http://test.ttn.tn/EfactService')
  await u.type(screen.getByLabelText('Identifiant'), 'sofem')
  await u.type(screen.getByLabelText('Mot de passe'), 's3cret')
  await u.click(screen.getByRole('button', { name: 'Enregistrer la connexion' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
    environnement: 'TEST', url: 'http://test.ttn.tn/EfactService', login: 'sofem', mot_de_passe: 's3cret', matricule: null,
  }))
  expect(await screen.findByRole('status')).toHaveTextContent('Connexion TTN enregistrée')
  expect(await screen.findByTestId('ttn-env')).toHaveTextContent('Test')
  expect(screen.queryByLabelText('Mot de passe')).not.toBeInTheDocument()
})

test('test the connection: success and TTN refusal are shown', async () => {
  const u = userEvent.setup()
  let ok = false
  mockApi({
    'GET /api/efacture/ttn': CONF,
    'POST /api/efacture/ttn/tester': () => (ok ? { ok: true, message: 'Connexion à TTN réussie' } : { ok: false, message: 'TTN a refusé la demande : Authentification refusée' }),
  })
  renderWithProviders(<TtnConnectionCard admin />)
  await u.click(await screen.findByRole('button', { name: 'Tester la connexion' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Authentification refusée')
  ok = true
  await u.click(screen.getByRole('button', { name: 'Tester la connexion' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Connexion à TTN réussie')
})

test('edit keeps the stored password when left empty; a refused save shows the reason', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/efacture/ttn': CONF, 'PUT /api/efacture/ttn': () => fail(400, 'Adresse du service TTN invalide') })
  renderWithProviders(<TtnConnectionCard admin />)
  await u.click(await screen.findByRole('button', { name: 'Modifier' }))
  expect(screen.getByLabelText('Identifiant')).toHaveValue('sofem')
  expect(screen.getByLabelText('Mot de passe')).toHaveAttribute('placeholder', 'Laisser vide pour garder le mot de passe enregistré')
  await u.selectOptions(screen.getByLabelText('Environnement'), 'PRODUCTION')
  await u.click(screen.getByRole('button', { name: 'Enregistrer la connexion' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ environnement: 'PRODUCTION', mot_de_passe: null }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Adresse du service TTN invalide')
})

test('remove after confirmation', async () => {
  const u = userEvent.setup()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const calls = mockApi({ 'GET /api/efacture/ttn': CONF, 'DELETE /api/efacture/ttn': { ok: true } })
  renderWithProviders(<TtnConnectionCard admin />)
  await u.click(await screen.findByRole('button', { name: 'Retirer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
})

test('not an administrator: read only', async () => {
  mockApi({ 'GET /api/efacture/ttn': { configure: false } })
  renderWithProviders(<TtnConnectionCard admin={false} />)
  expect(await screen.findByText('Seul un administrateur peut configurer la connexion TTN.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enregistrer la connexion' })).not.toBeInTheDocument()
})
