import { screen, waitFor, within } from '@testing-library/react'
import { onlineManager } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../auth/AuthProvider'
import { ThemeProvider } from '../../lib/theme'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { OperatorPage } from './OperatorPage'
import { enqueue, flushQueue, loadQueue } from './offlineQueue'

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const OFS = [
  {
    id: 7, numero: 'OF-0007', produit_nom: 'Axe transmission', quantite: 10, priorite: 'URGENTE', date_echeance: day(1), statut: 'IN_PROGRESS',
    operations: [
      { id: 70, of_id: 7, ordre: 1, operation_nom: 'Tournage', statut: 'IN_PROGRESS', debut: new Date(Date.now() - 25 * 60_000).toISOString(), machine_nom: 'Tour CNC', operateur_ids: '5', operateurs_noms: 'Sami Trabelsi' },
      { id: 71, of_id: 7, ordre: 2, operation_nom: 'Fraisage', statut: 'PENDING', operateur_ids: '5', operateurs_noms: 'Sami Trabelsi' },
      { id: 72, of_id: 7, ordre: 3, operation_nom: 'Contrôle final', statut: 'PENDING', operateur_ids: '5', operateurs_noms: 'Sami Trabelsi' },
      { id: 73, of_id: 7, ordre: 0, operation_nom: 'Découpe', statut: 'COMPLETED', operateur_ids: '5', operateurs_noms: 'Sami Trabelsi' },
      { id: 74, of_id: 7, ordre: 4, operation_nom: 'Soudure autrui', statut: 'PENDING', operateur_ids: '9', operateurs_noms: 'Leila Gharbi' },
    ],
  },
]
const base = {
  'GET /api/of': OFS,
  'POST /api/shifts/start': { already_started: true, id: 1, start_time: new Date(Date.now() - 3_600_000).toISOString() },
  'POST /api/shifts/ping': { ok: true },
  'POST /api/shifts/end': { ok: true },
  'GET /api/dashboard/operator/5/alerts': { alerts: [{ type: 'STOCK_WARNING', severity: 'CRITICAL', message: 'Stock insuffisant: Tôle (0.0/4.0 m²)', task_numero: 'OF-0007' }], total: 1 },
  'GET /api/dashboard/operator/5/material-status': { current_task: 'OF-0007', materials: [{ name: 'Tôle acier', unit: 'm²', needed: '4.0', available: '0.0', status: 'MISSING' }] },
}
const login = (role = 'OPERATOR') => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', role); localStorage.setItem('prenom', 'Sami'); localStorage.setItem('nom', 'Trabelsi'); localStorage.setItem('operateur_id', '5')
}
const view = () => renderWithProviders(<ThemeProvider><AuthProvider><OperatorPage /></AuthProvider></ThemeProvider>, '/operator')
beforeEach(() => { localStorage.clear(); login() })
afterEach(() => vi.unstubAllGlobals())

test('shows only my operations, with the blocked one locked and the alerts', async () => {
  mockApi(base)
  view()
  expect(await screen.findByText('Tournage')).toBeInTheDocument()
  expect(screen.getByText('Fraisage')).toBeInTheDocument()
  expect(screen.queryByText('Soudure autrui')).not.toBeInTheDocument()
  expect(screen.getByText('Attend : Fraisage')).toBeInTheDocument()
  expect(await screen.findByText('Stock insuffisant: Tôle (0.0/4.0 m²)')).toBeInTheDocument()
})

test('starting an operation sends only the status', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/of/7/operations/71': { message: 'ok' } })
  view()
  const card = (await screen.findByText('Fraisage')).closest('article') as HTMLElement
  await u.click(within(card).getByRole('button', { name: 'Démarrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'IN_PROGRESS' })
})

test('a refused start shows the server error', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/of/7/operations/71': () => fail(409, "L'opération précédente doit être démarrée") })
  view()
  const card = (await screen.findByText('Fraisage')).closest('article') as HTMLElement
  await u.click(within(card).getByRole('button', { name: 'Démarrer' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("L'opération précédente doit être démarrée")
})

test('finishing needs an in-page confirmation and sends the real duration and notes', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/of/7/operations/70': { message: 'ok' } })
  view()
  const card = (await screen.findByText('Tournage')).closest('article') as HTMLElement
  await u.click(within(card).getByRole('button', { name: 'Terminer' }))
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  const dur = within(card).getByLabelText('Durée réelle (min)')
  expect(Number((dur as HTMLInputElement).value)).toBeGreaterThanOrEqual(25)
  await u.clear(dur)
  await u.type(dur, '40')
  await u.type(within(card).getByLabelText('Remarques'), 'RAS')
  await u.click(within(card).getByRole('button', { name: 'Confirmer la fin' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'COMPLETED', duree_reelle: 40, notes: 'RAS' })
})

test('pause and resume are recorded on the server, so a reload keeps the pause', async () => {
  const u = userEvent.setup()
  let paused: string | null = null
  const ofs = () => OFS.map((o) => ({ ...o, operations: o.operations.map((op) => (op.id === 70 ? { ...op, pause_debut: paused, pause_secondes: 0 } : op)) }))
  const calls = mockApi({
    ...base,
    'GET /api/of': () => ofs(),
    'PUT /api/of/7/operations/70': (c: { body: unknown }) => { paused = (c.body as { pause: boolean }).pause ? new Date().toISOString() : null; return { message: 'ok' } },
  })
  view()
  const card = (await screen.findByText('Tournage')).closest('article') as HTMLElement
  await u.click(within(card).getByRole('button', { name: 'Pause' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ pause: true }))
  expect(await within(card).findByRole('button', { name: 'Reprendre' })).toBeInTheDocument()
  await u.click(within(card).getByRole('button', { name: 'Reprendre' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'PUT').at(-1)!.body).toEqual({ pause: false }))
  expect(await within(card).findByRole('button', { name: 'Pause' })).toBeInTheDocument()
})

test('reporting a problem posts a message to the supervisor', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/dashboard/operator/5/message': { status: 'sent' } })
  view()
  await screen.findByText('Tournage')
  await u.click(screen.getByRole('button', { name: 'Signaler un problème' }))
  await u.type(screen.getByLabelText('Message'), 'Fraise cassée')
  await u.click(screen.getByRole('button', { name: 'Envoyer' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/dashboard/operator/5/message')).toBe(true))
  expect(calls.find((c) => c.path === '/api/dashboard/operator/5/message')!.body).toEqual({ type: 'ISSUE', message: 'Fraise cassée' })
  expect(await screen.findByText('Message envoyé au chef.')).toBeInTheDocument()
})

test('a non-conformity report posts to the quality API', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/qualite/nc': { id: 3 } })
  view()
  await screen.findByText('Tournage')
  await u.click(screen.getByRole('button', { name: 'Signaler un problème' }))
  await u.click(screen.getByRole('radio', { name: 'Non-conformité' }))
  await u.type(screen.getByLabelText('Défaut constaté'), 'Ø trop grand')
  await u.click(screen.getByRole('button', { name: 'Envoyer' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/qualite/nc')).toBe(true))
  expect(calls.find((c) => c.path === '/api/qualite/nc')!.body).toEqual({ type_defaut: 'Ø trop grand', gravite: 'MINEURE', of_id: 7 })
})

test('ending the shift asks first, then clocks out', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  view()
  await screen.findByText('Tournage')
  await u.click(screen.getByRole('button', { name: 'Terminer mon shift' }))
  expect(calls.some((c) => c.path === '/api/shifts/end')).toBe(false)
  await u.click(screen.getByRole('button', { name: 'Laisser en cours et terminer le shift' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/shifts/end')).toBe(true))
})

test('a manager sees all operations', async () => {
  login('MANAGER')
  localStorage.removeItem('operateur_id')
  mockApi(base)
  view()
  expect(await screen.findByText('Soudure autrui')).toBeInTheDocument()
})

test('a list failure shows the error box', async () => {
  mockApi({ ...base, 'GET /api/of': () => fail(500, 'Boom') })
  view()
  expect(await screen.findByText(/Boom/)).toBeInTheDocument()
})

test('offline: a start is queued, shown as pending, and replayed when the connection returns', async () => {
  const u = userEvent.setup()
  let online = false
  const calls = mockApi({
    ...base,
    'PUT /api/of/7/operations/71': () => { if (!online) throw new TypeError('Failed to fetch'); return { message: 'ok' } },
  })
  view()
  const card = (await screen.findByText('Fraisage')).closest('article') as HTMLElement
  await u.click(within(card).getByRole('button', { name: 'Démarrer' }))
  expect(await screen.findByText(/1 action en attente de réseau/)).toBeInTheDocument()
  expect(JSON.parse(localStorage.getItem('sofem-opd-queue')!)).toHaveLength(1)
  online = true
  await u.click(screen.getByRole('button', { name: 'Envoyer maintenant' }))
  await waitFor(() => expect(screen.queryByText(/en attente de réseau/)).toBeNull())
  expect(calls.filter((c) => c.method === 'PUT' && c.body && (c.body as { statut?: string }).statut === 'IN_PROGRESS').length).toBe(2)
  expect(localStorage.getItem('sofem-opd-queue')).toBeNull()
})

test('ending the shift pauses my running operations first', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/of/7/operations/70': { message: 'ok' } })
  view()
  await screen.findByText('Tournage')
  await u.click(screen.getByRole('button', { name: 'Terminer mon shift' }))
  await u.click(screen.getByRole('button', { name: 'Mettre en pause et terminer le shift' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/shifts/end')).toBe(true))
  const writes = calls.filter((c) => c.path.endsWith('/70') || c.path === '/api/shifts/end')
  expect(writes.map((c) => c.method)).toEqual(['PUT', 'POST'])
  expect(writes[0].body).toEqual({ pause: true })
})

test('the shift stays open when an operation could not be paused', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/of/7/operations/70': () => fail(409, 'Pause refusée') })
  view()
  await screen.findByText('Tournage')
  await u.click(screen.getByRole('button', { name: 'Terminer mon shift' }))
  await u.click(screen.getByRole('button', { name: 'Mettre en pause et terminer le shift' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Pause refusée')
  expect(calls.some((c) => c.path === '/api/shifts/end')).toBe(false)
})

test('alerts are worded in the screen language from their values', async () => {
  mockApi({ ...base, 'GET /api/dashboard/operator/5/alerts': { alerts: [{ type: 'SCHEDULE_OVERDUE', severity: 'WARNING', message: 'x', params: { numero: 'OF-0007', hours: 3 } }] } })
  view()
  expect(await screen.findByText('Tâche en retard : OF-0007 (3 h de retard)')).toBeInTheDocument()
})

test('the next job comes first: startable, then priority, then due date', async () => {
  const op = (id: number, name: string) => ({ id, of_id: id, ordre: 1, operation_nom: name, statut: 'PENDING', operateur_ids: '5' })
  const of = (id: number, name: string, priorite: string, date_echeance: string | null) => ({ id, numero: `OF-${id}`, priorite, date_echeance, statut: 'APPROVED', operations: [op(id, name)] })
  const locked = { ...of(5, 'x', 'URGENT', day(0)), operations: [op(50, 'Avant'), { ...op(51, 'Bloquée'), of_id: 5, ordre: 2 }] }
  mockApi({ ...base, 'GET /api/of': [of(1, 'Normale tard', 'NORMAL', day(9)), of(2, 'Sans date', 'NORMAL', null), of(3, 'Normale bientôt', 'NORMAL', day(2)), locked, of(4, 'Haute', 'HAUTE', day(20))] })
  view()
  await screen.findByText('Bloquée')
  expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Avant', 'Haute', 'Normale bientôt', 'Normale tard', 'Sans date', 'Bloquée'])
})
test('rejected parts are noted and open a non-conformity already filled in', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/of/7/operations/70': { message: 'ok' } })
  view()
  const card = (await screen.findByText('Tournage')).closest('article') as HTMLElement
  await u.click(within(card).getByRole('button', { name: 'Terminer' }))
  await u.type(within(card).getByLabelText('Pièces rebutées (laisser vide si aucune)'), '2')
  await u.click(within(card).getByRole('button', { name: 'Confirmer la fin' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ quantite_rebut: 2 }))
  expect(screen.getByDisplayValue("2 pièce(s) rebutée(s) à l'opération Tournage")).toBeInTheDocument()
})

test('the job card prints a work sheet with the operations and materials, without any price', async () => {
  const u = userEvent.setup()
  const written: string[] = []
  const doc = document.implementation.createHTMLDocument('')
  vi.spyOn(window, 'open').mockReturnValue({ document: doc, focus: () => {}, print: () => written.push(doc.body.textContent ?? '') } as unknown as Window)
  mockApi({ ...base, 'GET /api/of/7': { numero: 'OF-0007', produit_nom: 'Axe transmission', quantite: 10, operations: [{ ordre: 1, operation_nom: 'Tournage', machine_nom: 'Tour CNC' }], bom: [{ materiau_id: 1, materiau_nom: 'Tôle acier', quantite_requise: 4, unite: 'm²' }] } })
  view()
  const card = (await screen.findByText('Tournage')).closest('article') as HTMLElement
  await u.click(within(card).getByRole('button', { name: /Plan et matières/ }))
  await u.click(await within(card).findByRole('button', { name: 'Imprimer la fiche' }))
  expect(written).toHaveLength(1)
  expect(written[0]).toContain('Fiche de travail OF-0007')
  expect(written[0]).toContain('1. Tournage (Tour CNC)')
  expect(written[0]).toContain('- Tôle acier : 4 m²')
  expect(written[0]).not.toMatch(/TND|prix/i)
})

test('an action queued by one operator is neither sent nor dropped when a colleague signs in', async () => {
  enqueue({ path: '/api/of/7/operations/71', method: 'PUT', body: { statut: 'IN_PROGRESS' } })
  localStorage.setItem('operateur_id', '9')
  const sent: string[] = []
  expect(await flushQueue(async (q) => { sent.push(q.path) })).toMatchObject({ sent: 0, left: 0 })
  expect(sent).toEqual([])
  localStorage.setItem('operateur_id', '5')
  expect(loadQueue()).toHaveLength(1)
  expect(await flushQueue(async (q) => { sent.push(q.path) })).toMatchObject({ sent: 1, left: 0 })
  expect(loadQueue()).toHaveLength(0)
})

test('actions done offline show on the card at once, then are sent once each with their age', async () => {
  const u = userEvent.setup()
  let online = false
  const calls = mockApi({ ...base, 'PUT /api/of/7/operations/71': () => { if (!online) throw new TypeError('Failed to fetch'); return { message: 'ok' } } })
  view()
  const card = () => screen.getByRole('article', { name: 'Fraisage' })
  await screen.findByText('Fraisage')
  await u.click(within(card()).getByRole('button', { name: 'Démarrer' }))
  expect(await within(card()).findByText('En attente d’envoi')).toBeInTheDocument()
  await u.click(within(card()).getByRole('button', { name: 'Pause' }))
  expect(await within(card()).findByRole('button', { name: 'Reprendre' })).toBeInTheDocument()
  // The next job is no longer locked behind it
  expect(within(screen.getByRole('article', { name: 'Contrôle final' })).getByRole('button', { name: 'Démarrer' })).toBeInTheDocument()
  // Ten minutes later the network is back
  localStorage.setItem('sofem-opd-queue', JSON.stringify(loadQueue().map((x) => ({ ...x, at: x.at - 600_000 }))))
  const before = calls.filter((c) => c.method === 'PUT').length
  online = true
  await u.click(screen.getByRole('button', { name: 'Envoyer maintenant' }))
  await waitFor(() => expect(screen.queryByText('En attente d’envoi')).toBeNull())
  const puts = calls.filter((c) => c.method === 'PUT')
  const sent = puts.slice(before)
  expect(sent.map((c) => c.body)).toEqual([{ statut: 'IN_PROGRESS', differe_secondes: expect.any(Number) }, { pause: true, differe_secondes: expect.any(Number) }])
  for (const c of sent) expect(Math.abs(c.body.differe_secondes - 600)).toBeLessThan(5)
  const action = (c: { url: string }) => new URL(c.url, 'http://x').searchParams.get('action')
  expect(action(sent[0])).toBe(action(puts[0]))   // same id as the first attempt: the server carries it out once
  expect(action(sent[1])).not.toBe(action(sent[0]))
})

test('an expired session or a failing server keeps the waiting actions', async () => {
  enqueue({ path: '/api/of/7/operations/71', method: 'PUT', body: { statut: 'IN_PROGRESS' } })
  mockApi({ ...base, 'PUT /api/of/7/operations/71': () => fail(503, 'Maintenance') })
  view()
  expect(await screen.findByText(/elles sont conservées : Maintenance/)).toBeInTheDocument()
  expect(loadQueue()).toHaveLength(1)
})

test('the action is kept even when the browser itself says it is offline', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'PUT /api/of/7/operations/71': () => { throw new TypeError('Failed to fetch') } })
  view()
  await screen.findByText('Fraisage')
  onlineManager.setOnline(false)
  try {
    await u.click(within(screen.getByRole('article', { name: 'Fraisage' })).getByRole('button', { name: 'Démarrer' }))
    await waitFor(() => expect(loadQueue()).toHaveLength(1))
  } finally { onlineManager.setOnline(true) }
})

test('the job card offers the drawings chosen for the workshop; a file that is gone says so', async () => {
  const u = userEvent.setup()
  vi.spyOn(window, 'open').mockReturnValue(null)
  const calls = mockApi({ ...base, 'GET /api/of/7': { numero: 'OF-0007', notes: 'Ébavurer', operations: [], bom: [] }, 'GET /api/of/7/plans': [{ id: 4, filename: 'plan-axe.pdf' }], 'GET /api/of/7/plans/4/download': () => fail(404, 'Document introuvable') })
  view()
  const card = (await screen.findByText('Tournage')).closest('article') as HTMLElement
  await u.click(within(card).getByRole('button', { name: /Plan et matières/ }))
  expect(await within(card).findByText('Ébavurer')).toBeInTheDocument()
  await u.click(await within(card).findByRole('button', { name: 'plan-axe.pdf' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/of/7/plans/4/download')).toBe(true))
  expect(await within(card).findByRole('alert')).toHaveTextContent('Document introuvable')
})
