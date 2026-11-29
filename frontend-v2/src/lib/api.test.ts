import { ApiError, api, login, onUnauthorized, openDocument, getSession, saveSession } from './api'

const err = async (p: Promise<unknown>) => (await p.then(() => { throw new Error('expected rejection') }, (x: unknown) => x)) as ApiError
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  localStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

test('sends bearer token and JSON body, returns parsed JSON', async () => {
  localStorage.setItem('token', 'T0K')
  fetchMock.mockResolvedValue(json(200, { id: 7 }))
  const r = await api<{ id: number }>('/api/clients', { method: 'POST', body: { nom: 'X' } })
  expect(r.id).toBe(7)
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/api/clients')
  expect(init.headers.Authorization).toBe('Bearer T0K')
  expect(init.headers['Content-Type']).toBe('application/json')
  expect(init.body).toBe('{"nom":"X"}')
})
test('builds a query string and skips empty params', async () => {
  fetchMock.mockResolvedValue(json(200, []))
  await api('/api/devis', { params: { statut: 'envoye', q: '', page: 2 } })
  expect(fetchMock.mock.calls[0][0]).toBe('/api/devis?statut=envoye&page=2')
})
test('throws ApiError using the new error body shape', async () => {
  fetchMock.mockResolvedValue(json(422, { ok: false, error: 'Client requis', detail: 'x', code: 'VALIDATION' }))
  const e = await err(api('/api/devis', { method: 'POST', body: {} }))
  expect(e).toBeInstanceOf(ApiError)
  expect(e.message).toBe('Client requis')
  expect(e.status).toBe(422)
  expect(e.code).toBe('VALIDATION')
})
test('reads a message and code nested inside error/detail objects (HTTPException with a dict body)', async () => {
  fetchMock.mockResolvedValue(json(400, { ok: false, error: { code: 'NO_SUPPLIER', error: 'Aucun fournisseur pour X' }, detail: { code: 'NO_SUPPLIER', error: 'Aucun fournisseur pour X' } }))
  const e = await err(api('/api/achats/da/1', { method: 'PUT', body: {} }))
  expect(e.message).toBe('Aucun fournisseur pour X')
  expect(e.code).toBe('NO_SUPPLIER')
})
test('a specific nested code wins over the generic top-level HTTP_xxx code (the real backend sends both)', async () => {
  fetchMock.mockResolvedValue(json(400, { ok: false, error: { code: 'NO_SUPPLIER', error: 'Aucun fournisseur' }, detail: { code: 'NO_SUPPLIER', error: 'Aucun fournisseur' }, code: 'HTTP_400' }))
  expect((await err(api('/x', { method: 'PUT', body: {} }))).code).toBe('NO_SUPPLIER')
  fetchMock.mockResolvedValue(json(409, { ok: false, error: 'Période clôturée', detail: 'Période clôturée', code: 'HTTP_409' }))
  expect((await err(api('/x', { method: 'PUT', body: {} }))).code).toBe('HTTP_409')
})
test('falls back to string detail, then detail.message', async () => {
  fetchMock.mockResolvedValueOnce(json(400, { detail: 'Mauvais' }))
  expect((await err(api('/a'))).message).toBe('Mauvais')
  fetchMock.mockResolvedValueOnce(json(400, { detail: { message: 'Objet' } }))
  expect((await err(api('/a'))).message).toBe('Objet')
})
test('401 clears the session, remembers the route and notifies', async () => {
  saveSession({ token: 'T', role: 'ADMIN', nom: 'A', prenom: 'B', operateur_id: '' })
  const spy = vi.fn()
  const off = onUnauthorized(spy)
  window.history.pushState({}, '', '/app/sales/quotes?x=1')
  fetchMock.mockResolvedValue(json(401, { detail: 'expired' }))
  await api('/api/devis').catch(() => {})
  expect(getSession()).toBeNull()
  expect(sessionStorage.getItem('sofem-return-to')).toBe('/sales/quotes?x=1')
  expect(spy).toHaveBeenCalledOnce()
  off()
})
test('login does not treat a wrong PIN 401 as an expired session', async () => {
  const spy = vi.fn()
  const off = onUnauthorized(spy)
  fetchMock.mockResolvedValue(json(401, { detail: 'PIN incorrect' }))
  await login('0000').catch(() => {})
  expect(spy).not.toHaveBeenCalled()
  off()
})
test('login stores the session on success', async () => {
  fetchMock.mockResolvedValue(json(200, { token: 'abc', role: 'ADMIN', nom: 'Ben', prenom: 'Sami', operateur_id: null }))
  const s = await login('1234')
  expect(s.token).toBe('abc')
  expect(getSession()?.role).toBe('ADMIN')
  expect(localStorage.getItem('token')).toBe('abc')
})
test('login flags MFA-required errors', async () => {
  fetchMock.mockResolvedValue(json(401, { detail: { message: 'MFA requise', mfa_required: true, mfa_token: 'm' } }))
  const e = await err(login('1234'))
  expect(e).toBeInstanceOf(ApiError)
  expect(e.mfaRequired).toBe(true)
  expect(e.message).toBe('MFA requise')
})
test('429 exposes Retry-After seconds', async () => {
  fetchMock.mockResolvedValue(new Response('{"detail":"Trop de tentatives"}', { status: 429, headers: { 'Retry-After': '42' } }))
  const e = await err(login('1234'))
  expect(e.retryAfter).toBe(42)
})
test('openDocument fetches with the Authorization header and opens a blob, never a token URL', async () => {
  localStorage.setItem('token', 'T0K')
  fetchMock.mockResolvedValue(new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }))
  const win = { location: { href: '' }, close: vi.fn(), document: { write: vi.fn() } }
  const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
  URL.createObjectURL = vi.fn(() => 'blob:xyz')
  await openDocument('/api/devis/3/pdf')
  expect(fetchMock.mock.calls[0][0]).toBe('/api/devis/3/pdf')
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer T0K')
  expect(String(fetchMock.mock.calls[0][0])).not.toMatch(/token=/)
  expect(win.location.href).toBe('blob:xyz')
  open.mockRestore()
})
test.each(['text/html', 'image/svg+xml', 'application/xhtml+xml', ''])('openDocument never renders a "%s" document in the app origin: it downloads inert bytes', async (type) => {
  const disposition = { 'content-disposition': 'attachment; filename="recu.html"' }
  const res = new Response('<script>alert(1)</script>', { status: 200, headers: { ...disposition, 'content-type': type || 'x' } })
  if (!type) res.headers.delete('content-type')
  fetchMock.mockResolvedValue(res)
  const win = { location: { href: '' }, close: vi.fn(), document: { write: vi.fn() } }
  const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
  const blobs: Blob[] = []
  URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:dl' })
  URL.revokeObjectURL = vi.fn()
  const names: string[] = []
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
  await openDocument('/api/charges/4/justificatif')
  expect(win.location.href).toBe('')
  expect(win.close).toHaveBeenCalled()
  expect(names).toEqual(['recu.html'])
  expect(blobs[0].type).toBe('application/octet-stream')
  click.mockRestore(); open.mockRestore()
})
