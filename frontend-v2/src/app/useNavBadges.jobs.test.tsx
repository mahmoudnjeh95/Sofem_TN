import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { mockApi } from '../test/mockApi'
import { createQueryClient } from '../lib/queryClient'
import { allItems } from './nav'
import { useNavBadges } from './useNavBadges'

afterEach(() => vi.unstubAllGlobals())
const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={createQueryClient({ retry: false })}>{children}</QueryClientProvider>
const jobsItem = () => allItems().find((i) => i.id === 'jobs')!

test('the jobs page shows the number of failed jobs in the menu, for administrators only', async () => {
  const calls = mockApi({ 'GET /api/admin/jobs': { stats: { counts: { failed: 3, queued: 0, running: 0, done: 9, cancelled: 0 } }, jobs: [] } })
  const { result } = renderHook(() => useNavBadges('ADMIN'), { wrapper: wrap })
  await waitFor(() => expect(result.current(jobsItem()).n).toBe(3))
  expect(result.current(jobsItem()).parts).toEqual([['failedJobs', 3]])
  expect(calls.find((c) => c.path === '/api/admin/jobs')?.url).toMatch(/status=failed/)

  const other = mockApi({ 'GET /api/admin/jobs': { stats: { counts: { failed: 3 } }, jobs: [] } })
  const manager = renderHook(() => useNavBadges('MANAGER'), { wrapper: wrap })
  await new Promise((r) => setTimeout(r, 50))
  expect(manager.result.current(jobsItem()).n).toBe(0)
  expect(other.some((c) => c.path === '/api/admin/jobs')).toBe(false)
})

test('a failing count shows nothing instead of breaking the menu', async () => {
  mockApi({ 'GET /api/admin/jobs': () => new Response('{}', { status: 500 }) })
  const { result } = renderHook(() => useNavBadges('ADMIN'), { wrapper: wrap })
  await new Promise((r) => setTimeout(r, 50))
  expect(result.current(jobsItem()).n).toBe(0)
})
