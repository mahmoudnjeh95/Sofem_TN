import { renderHook, act } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { useRowSelection } from './rowSelect'

describe('useRowSelection with a page of rows', () => {
  test('ticked rows that are no longer on screen are not counted', () => {
    type R = { id: number }
    const p1 = [{ id: 1 }, { id: 2 }]
    const p2 = [{ id: 3 }]
    const { result, rerender } = renderHook(({ rows }) => useRowSelection<R>((r) => r.id, () => 'x', 'h', rows), { initialProps: { rows: p1 } })
    act(() => { result.current.toggle(1); result.current.toggle(2) })
    expect(result.current.ids).toEqual([1, 2])
    rerender({ rows: p2 })
    expect(result.current.count).toBe(0)
    rerender({ rows: p1 })
    expect(result.current.ids).toEqual([1, 2])
  })
})
