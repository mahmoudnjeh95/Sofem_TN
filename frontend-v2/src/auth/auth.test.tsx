import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from './AuthProvider'
import { LoginPage } from './LoginPage'
import { RequireAuth } from './RequireAuth'

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const Where = () => <span data-testid="loc">{useLocation().pathname + useLocation().search}</span>
const app = (start = '/login') =>
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[start]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<RequireAuth />}>
            <Route path="*" element={<p>secret</p>} />
          </Route>
        </Routes>
        <Where />
      </MemoryRouter>
    </AuthProvider>,
  )
const signIn = async (u: ReturnType<typeof userEvent.setup>, username: string, password: string) => {
  const user = screen.getByLabelText('Nom d’utilisateur')
  await u.clear(user)
  if (username) await u.type(user, username)
  if (password) await u.type(screen.getByLabelText('Mot de passe'), password)
  await u.click(screen.getByRole('button', { name: 'Se connecter' }))
}

test('guard sends anonymous users to /login', () => {
  app('/sales/quotes')
  expect(screen.getByTestId('loc').textContent).toBe('/login')
  expect(screen.queryByText('secret')).toBeNull()
})
test('guard lets a signed-in user through', () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  app('/sales/quotes')
  expect(screen.getByText('secret')).toBeInTheDocument()
})
test('guard sends shop-floor roles to the in-app operator page', () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'OPERATOR')
  app('/sales/quotes')
  expect(screen.getByTestId('loc').textContent).toBe('/operator')
  expect(screen.getByText('secret')).toBeInTheDocument()
})
test('guard lets a manager open the operator page', () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'MANAGER')
  app('/operator')
  expect(screen.getByTestId('loc').textContent).toBe('/operator')
  expect(screen.getByText('secret')).toBeInTheDocument()
})
test('username + password log in and return to the remembered route', async () => {
  const u = userEvent.setup()
  sessionStorage.setItem('sofem-return-to', '/sales/quotes?x=1')
  fetchMock.mockResolvedValue(json(200, { token: 'abc', role: 'ADMIN', nom: 'B', prenom: 'S', operateur_id: null }))
  app('/login')
  await signIn(u, 'admin', 'Local-Test#2026')
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes?x=1'))
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ username: 'admin', password: 'Local-Test#2026' })
  expect(localStorage.getItem('sofem-last-username')).toBeNull()
})
test('an unsafe return-to (another site) is ignored', async () => {
  const u = userEvent.setup()
  sessionStorage.setItem('sofem-return-to', '//evil.example/x')
  fetchMock.mockResolvedValue(json(200, { token: 'abc', role: 'ADMIN', nom: 'B', prenom: 'S', operateur_id: null }))
  app('/login')
  await signIn(u, 'admin', 'Local-Test#2026')
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/'))
})
test('empty fields are refused without calling the server', async () => {
  const u = userEvent.setup()
  app('/login')
  await signIn(u, '', '')
  expect(await screen.findByRole('alert')).toHaveTextContent('Saisissez votre nom d’utilisateur et votre mot de passe')
  expect(fetchMock).not.toHaveBeenCalled()
})
test('wrong credentials show an error and clear only the password', async () => {
  const u = userEvent.setup()
  fetchMock.mockResolvedValue(json(401, { detail: 'Nom d’utilisateur ou mot de passe incorrect' }))
  app('/login')
  await signIn(u, 'admin', 'nope')
  expect(await screen.findByRole('alert')).toHaveTextContent('incorrect')
  expect(screen.getByTestId('loc').textContent).toBe('/login')
  expect(screen.getByLabelText('Nom d’utilisateur')).toHaveValue('admin')
  expect(screen.getByLabelText('Mot de passe')).toHaveValue('')
})
test('the password can be shown and hidden', async () => {
  const u = userEvent.setup()
  app('/login')
  const pw = screen.getByLabelText('Mot de passe')
  expect(pw).toHaveAttribute('type', 'password')
  await u.click(screen.getByRole('button', { name: 'Afficher le mot de passe' }))
  expect(pw).toHaveAttribute('type', 'text')
  await u.click(screen.getByRole('button', { name: 'Masquer le mot de passe' }))
  expect(pw).toHaveAttribute('type', 'password')
})
test('"remember me" keeps the username for the next visit', async () => {
  const u = userEvent.setup()
  fetchMock.mockResolvedValue(json(200, { token: 'abc', role: 'ADMIN', nom: 'B', prenom: 'S', operateur_id: null }))
  app('/login')
  await u.click(screen.getByLabelText('Se souvenir de mon identifiant sur cet appareil'))
  await signIn(u, 'jdoe', 'Forge@3026')
  await waitFor(() => expect(localStorage.getItem('sofem-last-username')).toBe('jdoe'))
})
test('a legacy account must choose a strong password before getting in', async () => {
  const u = userEvent.setup()
  fetchMock
    .mockResolvedValueOnce(json(403, { detail: { message: 'Choisissez', password_setup_required: true, setup_token: 'st' } }))
    .mockResolvedValueOnce(json(200, { token: 'abc', role: 'FINANCE', nom: 'B', prenom: 'S', operateur_id: null }))
  app('/login')
  await signIn(u, 'jdoe', '4821')
  expect(await screen.findByRole('heading', { name: 'Choisissez votre mot de passe' })).toBeInTheDocument()
  const save = screen.getByRole('button', { name: 'Enregistrer et continuer' })
  await u.type(screen.getByLabelText('Nouveau mot de passe'), 'weak')
  expect(save).toBeDisabled()
  await u.clear(screen.getByLabelText('Nouveau mot de passe'))
  await u.type(screen.getByLabelText('Nouveau mot de passe'), 'Forge@3026')
  await u.type(screen.getByLabelText('Confirmer le mot de passe'), 'Forge@3027')
  expect(screen.getByText('Les deux mots de passe ne correspondent pas')).toBeInTheDocument()
  expect(save).toBeDisabled()
  await u.clear(screen.getByLabelText('Confirmer le mot de passe'))
  await u.type(screen.getByLabelText('Confirmer le mot de passe'), 'Forge@3026')
  await u.click(save)
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/'))
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ setup_token: 'st', new_password: 'Forge@3026' })
})
test('MFA-required reveals the code field and retries with the code', async () => {
  const u = userEvent.setup()
  fetchMock
    .mockResolvedValueOnce(json(401, { detail: { message: 'MFA requise', mfa_required: true, mfa_token: 'm' } }))
    .mockResolvedValueOnce(json(200, { token: 'abc', role: 'MANAGER', nom: 'B', prenom: 'S', operateur_id: null }))
  app('/login')
  await signIn(u, 'boss', 'Forge@3026')
  const code = await screen.findByLabelText('Code d’authentification')
  await u.type(code, '123456')
  await u.click(screen.getByRole('button', { name: 'Se connecter' }))
  const logins = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/auth/login'))
  await waitFor(() => expect(logins()).toHaveLength(2))
  expect(JSON.parse(logins()[1][1].body)).toMatchObject({ username: 'boss', password: 'Forge@3026', mfa_code: '123456' })
})
test('rate limiting shows the wait time', async () => {
  const u = userEvent.setup()
  fetchMock.mockResolvedValue(json(429, { detail: 'x' }, { 'Retry-After': '30' }))
  app('/login')
  await signIn(u, 'admin', 'x')
  expect(await screen.findByRole('alert')).toHaveTextContent('30 s')
})
