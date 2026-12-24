import i18n, { setLang } from '../i18n'
import { mockApi } from '../test/mockApi'
import { login } from './api'
import { chooseLang } from './lang'

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); setLang('fr') })
afterEach(() => { vi.unstubAllGlobals(); setLang('fr') })
const session = { token: 'x', role: 'ADMIN', nom: 'A', prenom: 'B', operateur_id: null }

test('the app opens in the language of the account', async () => {
  mockApi({ 'POST /api/auth/login': { ...session, langue: 'ar' } })
  await login('a', 'b')
  expect(i18n.language).toBe('ar')
})
test('a language picked on the sign-in screen wins, and is kept with the account', async () => {
  const calls = mockApi({ 'POST /api/auth/login': { ...session, langue: 'ar' }, 'PUT /api/auth/langue': {} })
  chooseLang('en')
  expect(calls).toHaveLength(0)
  await login('a', 'b')
  expect(i18n.language).toBe('en')
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ langue: 'en' })
})
