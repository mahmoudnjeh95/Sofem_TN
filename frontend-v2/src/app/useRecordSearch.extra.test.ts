import { searchRecords } from './useRecordSearch'

afterEach(() => localStorage.clear())

test('finds delivery notes and suppliers for a role that can open those pages, and nothing else', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const lists: Record<string, unknown> = { '/api/bl': [{ id: 3, numero: 'BL-0003', client_nom: 'Delta' }], '/api/fournisseurs': [{ id: 4, nom: 'Delta Aciers' }] }
  const load = async (path: string) => lists[path] ?? []
  const hits = await searchRecords('delta', undefined, load)
  expect(hits.map((h) => h.path)).toEqual(expect.arrayContaining(['/sales/delivery/3', '/purchasing/suppliers']))
  localStorage.setItem('role', 'OPERATOR')
  expect((await searchRecords('delta', undefined, load)).filter((h) => h.kind === 'bl' || h.kind === 'supplier')).toEqual([])
})
