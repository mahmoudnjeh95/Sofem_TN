import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './AuthProvider'
import { LoginPage } from './LoginPage'
import { MfaEnroll } from './MfaEnroll'
import { MfaDrawer } from './MfaDrawer'
import { mfaConfirm } from './mfaApi'
import i18n from '../i18n'
import { getSession } from '../lib/api'
import { renderWithProviders } from '../test/mockApi'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const start = { mfa_secret: 'JBSWY3DPEHPK3PXP', otpauth_uri: 'otpauth://totp/x', qr_svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' }

test('enrolment: QR + grouped key, confirm with a code, backup codes gate the continue button', async () => {
  const u = userEvent.setup()
  const confirm = vi.fn().mockResolvedValue(['AAAA1111', 'BBBB2222'])
  const onDone = vi.fn()
  render(<MfaEnroll start={() => Promise.resolve(start)} confirm={confirm} onDone={onDone} />)
  expect(await screen.findByText('JBSW Y3DP EHPK 3PXP')).toBeInTheDocument()
  expect(screen.getByRole('img').getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
  const submit = screen.getByRole('button', { name: 'Confirmer' })
  expect(submit).toBeDisabled()
  await u.type(screen.getByLabelText('Code à 6 chiffres'), '123456')
  await u.click(submit)
  expect(confirm).toHaveBeenCalledWith('123456')
  expect(await screen.findByText('AAAA1111')).toBeInTheDocument()
  const go = screen.getByRole('button', { name: 'Continuer' })
  expect(go).toBeDisabled()
  await u.click(screen.getByRole('checkbox'))
  await u.click(go)
  expect(onDone).toHaveBeenCalled()
})

test('enrolment: a wrong code shows the error and stays on the code step', async () => {
  const u = userEvent.setup()
  const confirm = vi.fn().mockRejectedValue(new Error('Code invalide'))
  render(<MfaEnroll start={() => Promise.resolve(start)} confirm={confirm} onDone={() => {}} />)
  await u.type(await screen.findByLabelText('Code à 6 chiffres'), '000000')
  await u.click(screen.getByRole('button', { name: 'Confirmer' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Code invalide')
  expect(screen.queryByText('Codes de secours')).toBeNull()
})

test('login: a required-but-missing MFA forces enrolment, then signs in with the new session', async () => {
  const u = userEvent.setup()
  fetchMock.mockImplementation((url: string) => {
    if (url.includes('/api/auth/login')) return Promise.resolve(json(403, { detail: { message: 'MFA requise', mfa_setup_required: true, mfa_setup_token: 'tok' } }))
    if (url.includes('/mfa/setup/start')) return Promise.resolve(json(200, start))
    if (url.includes('/mfa/setup/finish')) return Promise.resolve(json(200, { token: 'sess', role: 'ADMIN', nom: 'B', prenom: 'S', operateur_id: null, backup_codes: ['AAAA1111'] }))
    return Promise.resolve(json(404, {}))
  })
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/login']}>
        <Routes><Route path="/login" element={<LoginPage />} /><Route path="*" element={<p>home</p>} /></Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
  await u.type(screen.getByLabelText('Nom d’utilisateur'), 'boss')
  await u.type(screen.getByLabelText('Mot de passe'), 'Forge@3026')
  await u.click(screen.getByRole('button', { name: 'Se connecter' }))
  expect(await screen.findByText('Activez la vérification en deux étapes')).toBeInTheDocument()
  expect(localStorage.getItem('token')).toBeNull()      // no session before the enrolment is confirmed
  await u.type(await screen.findByLabelText('Code à 6 chiffres'), '123456')
  await u.click(screen.getByRole('button', { name: 'Confirmer' }))
  expect(await screen.findByText('AAAA1111')).toBeInTheDocument()
  await u.click(screen.getByRole('checkbox'))
  await u.click(screen.getByRole('button', { name: 'Continuer' }))
  await waitFor(() => expect(localStorage.getItem('token')).toBe('sess'))
  expect(await screen.findByText('home')).toBeInTheDocument()
})

test('a wrong code in "my account" shows the error and does not sign out', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  fetchMock.mockImplementation((url: string) => Promise.resolve(url.includes('/mfa/status')
    ? json(200, { enabled: true, required: false, grace_until: null, in_grace: false, backup_codes_left: 5, enrolled_at: null })
    : json(401, { detail: 'Code invalide' })))
  renderWithProviders(<MfaDrawer open onOpenChange={() => {}} />)
  for (const [open, ok] of [['Désactiver', 'mfa.disableOk'], ['codes de secours', 'mfa.newCodesOk']]) {
    await u.click(await screen.findByRole('button', { name: new RegExp(open, 'i') }))
    await u.type(screen.getByLabelText(i18n.t('mfa.currentCode')), '000000')
    await u.click(screen.getByRole('button', { name: i18n.t(ok) }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Code invalide')
    expect(getSession()).not.toBeNull()
    await u.click(screen.getByRole('button', { name: 'Annuler' }))
  }
  await expect(mfaConfirm('000000')).rejects.toThrow('Code invalide')
  expect(getSession()).not.toBeNull()
})
