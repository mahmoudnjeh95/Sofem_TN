import { renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createQueryClient } from './queryClient'
import { useClients, useProduits, useRates } from './queries'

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
