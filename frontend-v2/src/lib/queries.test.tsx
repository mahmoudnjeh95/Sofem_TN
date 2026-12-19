import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createQueryClient } from './queryClient'
import { useClients, useOptimisticMutation, useProduits, useRates } from './queries'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={createQueryClient()}>{children}</QueryClientProvider>
beforeEach(() => { localStorage.clear(); fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => vi.unstubAllGlobals())

test('useRates defaults while loading then reads the settings', async () => {
  fetchMock.mockResolvedValue(json(200, { tva_rate: '13', fodec_rate: '0', timbre_montant: '2' }))
  const { result } = renderHook(() => useRates(), { wrapper })
  expect(result.current).toEqual({ tva: 19, fodec: 1, timbre: 1 })
  await waitFor(() => expect(result.current.tva).toBe(13))
  expect(fetchMock.mock.calls[0][0]).toBe('/api/settings/flat')
  expect(result.current).toEqual({ tva: 13, fodec: 0, timbre: 2 })
})
test('useClients returns the rows and asks for inactive ones only when requested', async () => {
  fetchMock.mockResolvedValue(json(200, [{ id: 1, nom: 'A' }]))
  const { result } = renderHook(() => useClients({ showInactive: true }), { wrapper })
  await waitFor(() => expect(result.current.data).toEqual([{ id: 1, nom: 'A' }]))
  expect(fetchMock.mock.calls[0][0]).toBe('/api/clients?show_inactive=true')
})
test('a 403 is exposed as an error and not retried', async () => {
  fetchMock.mockResolvedValue(json(403, { error: 'Accès refusé' }))
  const { result } = renderHook(() => useProduits(), { wrapper })
  await waitFor(() => expect(result.current.isError).toBe(true))
  expect((result.current.error as Error).message).toBe('Accès refusé')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

describe('useOptimisticMutation', () => {
  const setup = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    qc.setQueryData(['things'], [{ id: 1, on: false }, { id: 2, on: false }])
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    return { qc, wrapper }
  }
  const targets = [{ queryKey: ['things'], apply: (l: { id: number; on: boolean }[], id: number) => l.map((x) => (x.id === id ? { ...x, on: !x.on } : x)) }]

  test('patches the cache at once and keeps it on success', async () => {
    const { qc, wrapper } = setup()
    let release!: () => void
    const { result } = renderHook(() => useOptimisticMutation<number>({ mutationFn: () => new Promise((r) => { release = () => r(undefined) }), targets }), { wrapper })
    act(() => { result.current.mutate(1) })
    await waitFor(() => expect((qc.getQueryData(['things']) as { on: boolean }[])[0].on).toBe(true))
    release()
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
  })

  test('rolls back when the request fails', async () => {
    const { qc, wrapper } = setup()
    const onError = vi.fn()
    const { result } = renderHook(() => useOptimisticMutation<number>({ mutationFn: () => Promise.reject(new Error('nope')), targets, onError }), { wrapper })
    act(() => { result.current.mutate(2) })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(qc.getQueryData(['things'])).toEqual([{ id: 1, on: false }, { id: 2, on: false }])
    expect(onError).toHaveBeenCalled()
  })
})
