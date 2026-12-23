import { ApiError } from '../../lib/api'
import { clearQueue, enqueue, flushQueue, loadQueue, withQueued } from './offlineQueue'

beforeEach(() => { localStorage.clear(); clearQueue() })
const item = (n: number) => ({ path: `/api/of/1/operations/${n}`, method: 'PUT', body: { statut: 'IN_PROGRESS' } })

test('keeps actions in order and sends them all', async () => {
  enqueue(item(1)); enqueue(item(2))
  const seen: string[] = []
  const r = await flushQueue(async (q) => { seen.push(q.path) })
  expect(seen).toEqual([item(1).path, item(2).path])
  expect(r).toEqual({ sent: 2, left: 0, refused: [] })
  expect(loadQueue()).toEqual([])
})
test('stops at a network failure and keeps the rest', async () => {
  enqueue(item(1)); enqueue(item(2))
  const r = await flushQueue(async () => { throw new TypeError('Failed to fetch') })
  expect(r.left).toBe(2)
  expect(loadQueue()).toHaveLength(2)
})
test('drops an action the server refuses and continues', async () => {
  enqueue(item(1)); enqueue(item(2))
  let n = 0
  const r = await flushQueue(async () => { if (n++ === 0) throw new ApiError('Opération déjà terminée', 409, null) })
  expect(r).toEqual({ sent: 1, left: 0, refused: ['Opération déjà terminée'] })
})

test.each([401, 408, 429, 500, 503])('a %i says nothing about the action: it is kept, in order, and the reason given', async (status) => {
  enqueue(item(1)); enqueue(item(2))
  let calls = 0
  const r = await flushQueue(async () => { calls++; throw new ApiError('Plus tard', status, null) })
  expect(calls).toBe(1)
  expect(r).toEqual({ sent: 0, left: 2, refused: [], stopped: 'Plus tard' })
  expect(loadQueue().map((x) => x.path)).toEqual([item(1).path, item(2).path])
})
test('two flushes at once send each action once', async () => {
  enqueue(item(1)); enqueue(item(2))
  const seen: string[] = []
  const send = async (q: { path: string }) => { await new Promise((r) => setTimeout(r, 5)); seen.push(q.path) }
  await Promise.all([flushQueue(send), flushQueue(send)])
  expect(seen).toEqual([item(1).path, item(2).path])
})
test('an action added while sending is sent in the same run', async () => {
  enqueue(item(1))
  const seen: string[] = []
  await flushQueue(async (q) => { if (!seen.length) enqueue(item(2)); seen.push(q.path) })
  expect(seen).toEqual([item(1).path, item(2).path])
})
test('waiting actions are applied to the operations they concern, at the time they were done', () => {
  const at = Date.UTC(2026, 0, 5, 8)
  const q = (body: Record<string, unknown>, min: number) => ({ id: `${min}`, path: '/api/of/1/operations/2', method: 'PUT', body, at: at + min * 60_000 })
  const ofs = [{ id: 1, operations: [{ id: 2, statut: 'PENDING' }, { id: 3, statut: 'PENDING' }] }]
  const [a, b] = withQueued(ofs, [q({ statut: 'IN_PROGRESS' }, 0), q({ pause: true }, 10), q({ pause: false }, 15)])[0].operations!
  expect(a).toMatchObject({ statut: 'IN_PROGRESS', debut: new Date(at).toISOString(), pause_debut: null, pause_secondes: 300, waiting: true })
  expect(b).toEqual({ id: 3, statut: 'PENDING' })
  expect(withQueued(ofs, [])).toBe(ofs)
})
