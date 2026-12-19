import { ApiError } from '../../lib/api'
import { clearQueue, enqueue, flushQueue, loadQueue } from './offlineQueue'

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
