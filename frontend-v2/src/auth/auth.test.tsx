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
const pin = async (u: ReturnType<typeof userEvent.setup>, digits: string) => {
  for (const d of digits) await u.click(screen.getByRole('button', { name: `Chiffre ${d}` }))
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
test('4 digits log in and return to the remembered route', async () => {
  const u = userEvent.setup()
  sessionStorage.setItem('sofem-return-to', '/sales/quotes?x=1')
  fetchMock.mockResolvedValue(json(200, { token: 'abc', role: 'ADMIN', nom: 'B', prenom: 'S', operateur_id: null }))
  app('/login')
  await pin(u, '1234')
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes?x=1'))
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).pin).toBe('1234')
})
test('wrong PIN shows an error and clears the digits', async () => {
  const u = userEvent.setup()
  fetchMock.mockResolvedValue(json(401, { detail: 'PIN incorrect' }))
  app('/login')
  await pin(u, '0000')
  expect(await screen.findByRole('alert')).toHaveTextContent('PIN incorrect')
  expect(screen.getByTestId('loc').textContent).toBe('/login')
  expect(screen.getByRole('status')).toHaveTextContent('0/4')
})
test('MFA-required reveals the code field and retries with the code', async () => {
  const u = userEvent.setup()
  fetchMock
    .mockResolvedValueOnce(json(401, { detail: { message: 'MFA requise', mfa_required: true, mfa_token: 'm' } }))
    .mockResolvedValueOnce(json(200, { token: 'abc', role: 'MANAGER', nom: 'B', prenom: 'S', operateur_id: null }))
  app('/login')
  await pin(u, '1234')
  const code = await screen.findByLabelText('Code d’authentification')
  await u.type(code, '123456')
  await u.click(screen.getByRole('button', { name: 'Se connecter' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ pin: '1234', mfa_code: '123456' })
})
test('rate limiting shows the wait time', async () => {
  const u = userEvent.setup()
  fetchMock.mockResolvedValue(json(429, { detail: 'x' }, { 'Retry-After': '30' }))
  app('/login')
  await pin(u, '1234')
  expect(await screen.findByRole('alert')).toHaveTextContent('30 s')
})
