import { act, renderHook } from '@testing-library/react'
import { useLastUsed } from './useLastUsed'

beforeEach(() => localStorage.clear())

test('remembers the last value across mounts', () => {
  const a = renderHook(() => useLastUsed('devis.warehouse'))
  expect(a.result.current[0]).toBeNull()
  act(() => a.result.current[1]('W2'))
  const b = renderHook(() => useLastUsed('devis.warehouse'))
  expect(b.result.current[0]).toBe('W2')
})
