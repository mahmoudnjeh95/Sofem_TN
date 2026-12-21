import { ApiError, api, login, onUnauthorized, openDocument, getSession, saveSession, setupPassword } from './api'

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
test('login does not treat a wrong password 401 as an expired session', async () => {
  const spy = vi.fn()
  const off = onUnauthorized(spy)
  fetchMock.mockResolvedValue(json(401, { detail: 'Nom d’utilisateur ou mot de passe incorrect' }))
  await login('admin', 'wrong').catch(() => {})
  expect(spy).not.toHaveBeenCalled()
  off()
})
test('login stores the session on success', async () => {
  fetchMock.mockResolvedValue(json(200, { token: 'abc', role: 'ADMIN', nom: 'Ben', prenom: 'Sami', operateur_id: null }))
  const s = await login(' admin ', 'S3cret!pw')
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ username: 'admin', password: 'S3cret!pw', mfa_code: null })
  expect(s.token).toBe('abc')
  expect(getSession()?.role).toBe('ADMIN')
  expect(localStorage.getItem('token')).toBe('abc')
})
test('login flags MFA-required errors', async () => {
  fetchMock.mockResolvedValue(json(401, { detail: { message: 'MFA requise', mfa_required: true, mfa_token: 'm' } }))
  const e = await err(login('admin', 'pw'))
  expect(e).toBeInstanceOf(ApiError)
  expect(e.mfaRequired).toBe(true)
  expect(e.message).toBe('MFA requise')
})
test('login flags a required password setup and setupPassword finishes the sign-in', async () => {
  fetchMock.mockResolvedValueOnce(json(403, { detail: { message: 'Choisissez un nouveau mot de passe', password_setup_required: true, setup_token: 'st' } }))
  const e = await err(login('admin', '4821'))
  expect(e.setupToken).toBe('st')
  fetchMock.mockResolvedValueOnce(json(200, { token: 'new', role: 'ADMIN', nom: 'B', prenom: 'S', operateur_id: null }))
  const s = await setupPassword('st', 'Forge@3026x')
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ setup_token: 'st', new_password: 'Forge@3026x' })
  expect(s.token).toBe('new')
  expect(localStorage.getItem('token')).toBe('new')
})
test('429 exposes Retry-After seconds', async () => {
  fetchMock.mockResolvedValue(new Response('{"detail":"Trop de tentatives"}', { status: 429, headers: { 'Retry-After': '42' } }))
  const e = await err(login('admin', 'pw'))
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

describe('Idempotency-Key', () => {
  const keyOf = (i: number) => fetchMock.mock.calls[i][1].headers['Idempotency-Key'] as string
  test('every POST to /api carries a key; GET and /api/auth do not', async () => {
    fetchMock.mockImplementation(async () => json(200, {}))
    await api('/api/clients', { method: 'POST', body: { nom: 'A' } })
    await api('/api/clients')
    await api('/api/auth/login', { method: 'POST', body: { username: 'u' } })
    expect(keyOf(0)).toMatch(/^[A-Za-z0-9_.:-]{8,128}$/)
    expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBeUndefined()
    expect(fetchMock.mock.calls[2][1].headers['Idempotency-Key']).toBeUndefined()
  })
  test('a double click (same request in flight) reuses one key; the next action after an answer gets a new one', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    fetchMock.mockImplementation(async () => { await gate; return json(201, { id: 1 }) })
    const a = api('/api/clients', { method: 'POST', body: { nom: 'A' } })
    const b = api('/api/clients', { method: 'POST', body: { nom: 'A' } })
    const other = api('/api/clients', { method: 'POST', body: { nom: 'B' } })
    release()
    await Promise.all([a, b, other])
    expect(keyOf(0)).toBe(keyOf(1))
    expect(keyOf(2)).not.toBe(keyOf(0))
    fetchMock.mockImplementation(async () => json(201, { id: 2 }))
    await api('/api/clients', { method: 'POST', body: { nom: 'A' } })
    expect(keyOf(3)).not.toBe(keyOf(0))
  })
  test('a retry after a lost connection or a gateway error keeps the key; after a real answer it does not', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await err(api('/api/devis', { method: 'POST', body: { c: 1 } }))
    fetchMock.mockResolvedValueOnce(json(504, { detail: 'timeout' }))
    await err(api('/api/devis', { method: 'POST', body: { c: 1 } }))
    fetchMock.mockResolvedValueOnce(json(422, { detail: 'invalide' }))
    await err(api('/api/devis', { method: 'POST', body: { c: 1 } }))
    fetchMock.mockResolvedValueOnce(json(201, { id: 3 }))
    await api('/api/devis', { method: 'POST', body: { c: 1 } })
    expect(keyOf(1)).toBe(keyOf(0))
    expect(keyOf(2)).toBe(keyOf(0))      // the 504 kept it; the 422 answer then dropped it
    expect(keyOf(3)).not.toBe(keyOf(0))
  })
  test('an explicit key is sent as given, and false sends none', async () => {
    fetchMock.mockImplementation(async () => json(200, {}))
    await api('/api/qualite/nc', { method: 'POST', body: { a: 1 }, idempotencyKey: 'opd-123-abc' })
    await api('/api/shifts/ping', { method: 'POST', idempotencyKey: false })
    expect(keyOf(0)).toBe('opd-123-abc')
    expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBeUndefined()
  })
})

describe('request id', () => {
  const withRid = (status: number, body: unknown, rid?: string) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...(rid ? { 'X-Request-ID': rid } : {}) } })
  test('a server error shows its reference in the message and exposes it', async () => {
    fetchMock.mockResolvedValue(withRid(500, { ok: false, error: 'Erreur interne du serveur', code: 'INTERNAL_ERROR' }, 'a1b2c3d4e5f60718'))
    const e = await err(api('/api/devis', { method: 'POST', body: { x: 1 } }))
    expect(e.requestId).toBe('a1b2c3d4e5f60718')
    expect(e.message).toBe('Erreur interne du serveur (réf. a1b2c3d4e5f60718)')
  })
  test('falls back to the id in the body when the header is hidden', async () => {
    fetchMock.mockResolvedValue(withRid(503, { error: 'Serveur très sollicité', request_id: 'feedfacefeedface' }))
    const e = await err(api('/api/x'))
    expect(e.requestId).toBe('feedfacefeedface')
    expect(e.message).toContain('(réf. feedfacefeedface)')
  })
  test('a user mistake (4xx) keeps its message untouched but still carries the id', async () => {
    fetchMock.mockResolvedValue(withRid(422, { ok: false, error: 'Client requis' }, 'a1b2c3d4e5f60718'))
    const e = await err(api('/api/devis', { method: 'POST', body: {} }))
    expect(e.message).toBe('Client requis')
    expect(e.requestId).toBe('a1b2c3d4e5f60718')
  })
  test('no id from the server, no suffix', async () => {
    fetchMock.mockResolvedValue(withRid(500, { error: 'Erreur interne du serveur' }))
    expect((await err(api('/api/x'))).message).toBe('Erreur interne du serveur')
  })
})

describe('rate limit and time limit answers', () => {
  test('429 keeps the server message and Retry-After', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: false, error: 'Trop de demandes (documents PDF) : limite de 60 par minute. Réessayez dans 12 s.', code: 'RATE_LIMITED' }),
      { status: 429, headers: { 'content-type': 'application/json', 'Retry-After': '12' } }))
    const e = await err(api('/api/factures/1/pdf'))
    expect(e.status).toBe(429)
    expect(e.retryAfter).toBe(12)
    expect(e.code).toBe('RATE_LIMITED')
    expect(e.message).toContain('Réessayez dans 12 s')
  })
  test('504 shows the timeout message with its reference', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: false, error: 'Traitement trop long (plus de 40 s).', code: 'REQUEST_TIMEOUT' }),
      { status: 504, headers: { 'content-type': 'application/json', 'X-Request-ID': 'abcdef0123456789' } }))
    const e = await err(api('/api/analytics/production'))
    expect(e.message).toBe('Traitement trop long (plus de 40 s). (réf. abcdef0123456789)')
  })
})

describe('If-Match (optimistic locking)', () => {
  test('an edit sends the version it was made from, quoted', async () => {
    fetchMock.mockImplementation(async () => json(200, { id: 1 }))
    await api('/api/devis/1', { method: 'PUT', body: { notes: 'x' }, ifMatch: 7 })
    expect(fetchMock.mock.calls[0][1].headers['If-Match']).toBe('"7"')
  })
  test('no version, no header (legacy rows, creations)', async () => {
    fetchMock.mockImplementation(async () => json(200, { id: 1 }))
    await api('/api/devis/1', { method: 'PUT', body: {}, ifMatch: undefined })
    await api('/api/devis/1', { method: 'PUT', body: {}, ifMatch: null })
    await api('/api/devis', { method: 'POST', body: {} })
    for (const c of fetchMock.mock.calls) expect(c[1].headers['If-Match']).toBeUndefined()
  })
  test('a refused edit is an ApiError carrying the conflict code and the readable message', async () => {
    fetchMock.mockResolvedValue(json(409, { ok: false, error: { code: 'VERSION_CONFLICT', error: 'Ce document a été modifié par quelqu\u2019un d\u2019autre', current_version: 8 }, detail: { code: 'VERSION_CONFLICT' }, code: 'HTTP_409' }))
    const e = await err(api('/api/devis/1', { method: 'PUT', body: {}, ifMatch: 7 }))
    expect(e.status).toBe(409)
    expect(e.code).toBe('VERSION_CONFLICT')
    expect(e.message).toContain('modifié par quelqu\u2019un d\u2019autre')
  })
})

describe('truncated lists', () => {
  test('a list the server cut at its default size is reported with its real total', async () => {
    const { onTruncated } = await import('./truncation')
    const seen: unknown[] = []
    const off = onTruncated((t) => seen.push(t))
    fetchMock.mockResolvedValue(new Response('[]', { status: 200, headers: { 'content-type': 'application/json', 'X-Truncated': 'true', 'X-Total-Count': '1342' } }))
    await api('/api/achats/br', { params: { q: 'x' } })
    off()
    expect(seen).toEqual([{ path: '/api/achats/br', total: 1342 }])
  })
  test('a complete list, or a page the caller asked for, reports nothing', async () => {
    const { onTruncated } = await import('./truncation')
    const seen: unknown[] = []
    const off = onTruncated((t) => seen.push(t))
    fetchMock.mockResolvedValue(new Response('[]', { status: 200, headers: { 'content-type': 'application/json', 'X-Total-Count': '40' } }))
    await api('/api/devis', { params: { limit: 5 } })
    off()
    expect(seen).toEqual([])
  })
})

describe('cookie session (httpOnly cookie, no token in the page)', () => {
  afterEach(() => { document.cookie = 'sofem_csrf=; Max-Age=0' })

  test('login asks for a cookie session and stores only the profile', async () => {
    fetchMock.mockResolvedValue(json(200, { role: 'ADMIN', nom: 'Ben', prenom: 'Sami', operateur_id: null }))
    const s = await login('admin', 'S3cret!pw')
    expect(fetchMock.mock.calls[0][1].headers['X-Session-Mode']).toBe('cookie')
    expect(s.token).toBe('')
    expect(localStorage.getItem('token')).toBeNull()
    expect(getSession()?.role).toBe('ADMIN')           // still "signed in": the marker stands for the cookie
  })

  test('writes echo the CSRF cookie, reads and bearer sessions do not need it', async () => {
    fetchMock.mockResolvedValue(json(200, {}))
    saveSession({ token: '', role: 'ADMIN', nom: 'B', prenom: 'S', operateur_id: null })
    document.cookie = 'sofem_csrf=abc123'
    await api('/api/clients', { method: 'POST', body: { nom: 'X' } })
    await api('/api/clients')
    expect(fetchMock.mock.calls[0][1].headers['X-CSRF-Token']).toBe('abc123')
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined()
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBeUndefined()
    localStorage.setItem('token', 'T')                  // a bearer token wins: no CSRF header
    await api('/api/clients', { method: 'POST', body: {} })
    expect(fetchMock.mock.calls[2][1].headers).toMatchObject({ Authorization: 'Bearer T' })
    expect(fetchMock.mock.calls[2][1].headers['X-CSRF-Token']).toBeUndefined()
  })

  test('logout tells the server to clear the cookies, then forgets the profile', async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }))
    saveSession({ token: '', role: 'ADMIN', nom: 'B', prenom: 'S', operateur_id: null })
    const { logout } = await import('./api')
    logout()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/logout')
    expect(getSession()).toBeNull()
  })
})
