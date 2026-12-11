import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { SigningCertificateCard } from './SigningCertificateCard'

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString()
const CERT = {
  configure: true, titulaire: 'Mahmoud Test', emetteur: 'TnTrust Qualified Gov CA', numero_serie: '1A2B',
  valide_du: '2026-01-01T00:00:00+00:00', valide_au: inDays(200), role_signataire: 'Gérant',
  importe_le: '2026-12-11T10:00:00', importe_par_nom: 'Admin SOFEM', probleme: null,
}
afterEach(() => vi.unstubAllGlobals())

test('no certificate: says files are unsigned; the admin imports a .p12 with its password and role', async () => {
  const u = userEvent.setup()
  let stored: unknown = { configure: false }
  const calls = mockApi({
    'GET /api/efacture/certificat': () => stored,
    'POST /api/efacture/certificat': () => { stored = CERT; return CERT },
  })
  renderWithProviders(<SigningCertificateCard admin />)
  expect(await screen.findByTestId('cert-none')).toHaveTextContent('non signés')
  await u.click(screen.getByRole('button', { name: 'Importer' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Choisissez le fichier du certificat.')
  const file = new File([new Uint8Array([48, 130])], 'sofem.p12', { type: 'application/x-pkcs12' })
  await u.upload(screen.getByLabelText('Fichier du certificat (.p12 / .pfx)'), file)
  await u.type(screen.getByLabelText('Mot de passe du fichier'), 's3cret')
  await u.type(screen.getByLabelText('Rôle du signataire'), 'Gérant')
  await u.click(screen.getByRole('button', { name: 'Importer' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ mot_de_passe: 's3cret', role: 'Gérant' }))
  const sent = calls.find((c) => c.method === 'POST')
  expect((sent && (sent.body as { fichier: File }).fichier.name)).toBe('sofem.p12')
  expect(await screen.findByRole('status')).toHaveTextContent('Certificat importé')
  expect(await screen.findByTestId('cert-holder')).toHaveTextContent('Mahmoud Test')
  expect(screen.queryByLabelText('Mot de passe du fichier')).not.toBeInTheDocument()
})

test('a refused file shows the reason from the server', async () => {
  const u = userEvent.setup()
  mockApi({
    'GET /api/efacture/certificat': { configure: false },
    'POST /api/efacture/certificat': () => fail(400, 'Fichier illisible ou mot de passe incorrect'),
  })
  renderWithProviders(<SigningCertificateCard admin />)
  await u.upload(await screen.findByLabelText('Fichier du certificat (.p12 / .pfx)'), new File(['x'], 'a.pfx'))
  await u.click(screen.getByRole('button', { name: 'Importer' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('mot de passe incorrect')
})

test('a stored certificate: details, expiry warning under 30 days, replace and remove', async () => {
  const u = userEvent.setup()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const calls = mockApi({
    'GET /api/efacture/certificat': { ...CERT, valide_au: inDays(10.5) },
    'DELETE /api/efacture/certificat': { ok: true },
  })
  renderWithProviders(<SigningCertificateCard admin />)
  expect(await screen.findByTestId('cert-holder')).toHaveTextContent('Mahmoud Test')
  expect(screen.getByText('Les fichiers E-Facture sont signés avec ce certificat.')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('expire dans 10 jours')
  expect(screen.queryByLabelText('Mot de passe du fichier')).not.toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Remplacer' }))
  expect(screen.getByLabelText('Rôle du signataire')).toHaveValue('Gérant')
  await u.click(screen.getByRole('button', { name: 'Annuler' }))
  await u.click(screen.getByRole('button', { name: 'Retirer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
})

test('a certificate that can no longer sign shows the problem', async () => {
  mockApi({ 'GET /api/efacture/certificat': { ...CERT, probleme: 'Le certificat a expiré le 01/12/2026 : importez le nouveau' } })
  renderWithProviders(<SigningCertificateCard admin />)
  expect(await screen.findByRole('alert')).toHaveTextContent('a expiré')
})

test('not an administrator: read only, no import form', async () => {
  mockApi({ 'GET /api/efacture/certificat': { configure: false } })
  renderWithProviders(<SigningCertificateCard admin={false} />)
  expect(await screen.findByText('Seul un administrateur peut importer le certificat.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Importer' })).not.toBeInTheDocument()
})
