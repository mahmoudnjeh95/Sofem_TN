import { watchIdle } from './idleLogout'

afterEach(() => vi.useRealTimers())

test('signs out after the delay without activity, and activity restarts the delay', () => {
  vi.useFakeTimers()
  const onIdle = vi.fn()
  const stop = watchIdle(10, onIdle)
  vi.advanceTimersByTime(9 * 60_000)
  window.dispatchEvent(new Event('keydown'))
  vi.advanceTimersByTime(9 * 60_000)
  expect(onIdle).not.toHaveBeenCalled()
  vi.advanceTimersByTime(60_000)
  expect(onIdle).toHaveBeenCalledTimes(1)
  stop()
})
test('0 minutes means never', () => {
  vi.useFakeTimers()
  const onIdle = vi.fn()
  watchIdle(0, onIdle)
  vi.advanceTimersByTime(24 * 60 * 60_000)
  expect(onIdle).not.toHaveBeenCalled()
})

test('warns one minute before, and activity takes the warning back', () => {
  vi.useFakeTimers()
  const onIdle = vi.fn(), onWarn = vi.fn()
  const stop = watchIdle(10, onIdle, onWarn)
  vi.advanceTimersByTime(9 * 60_000)
  expect(onWarn).toHaveBeenLastCalledWith(true)
  window.dispatchEvent(new Event('keydown'))
  expect(onWarn).toHaveBeenLastCalledWith(false)
  expect(onIdle).not.toHaveBeenCalled()
  stop()
  vi.useRealTimers()
})

describe('several tabs', () => {
  const KEY = 'sofem-last-activity'
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers() })
  test('work in another tab keeps this one signed in, and the delay runs from that work', () => {
    const onIdle = vi.fn(), onWarn = vi.fn()
    const stop = watchIdle(10, onIdle, onWarn)
    vi.advanceTimersByTime(8 * 60_000)
    localStorage.setItem(KEY, String(Date.now()))           // the other tab
    vi.advanceTimersByTime(8 * 60_000)
    expect(onIdle).not.toHaveBeenCalled()
    expect(onWarn).not.toHaveBeenCalledWith(true)
    vi.advanceTimersByTime(60_000)
    expect(onWarn).toHaveBeenLastCalledWith(true)
    vi.advanceTimersByTime(60_000)
    expect(onIdle).toHaveBeenCalledTimes(1)
    stop()
  })
  test('activity in another tab takes the warning back at once', () => {
    const onWarn = vi.fn()
    const stop = watchIdle(10, vi.fn(), onWarn)
    vi.advanceTimersByTime(9 * 60_000)
    expect(onWarn).toHaveBeenLastCalledWith(true)
    localStorage.setItem(KEY, String(Date.now()))
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
    expect(onWarn).toHaveBeenLastCalledWith(false)
    stop()
  })
  test('activity here is told to the other tabs', () => {
    const stop = watchIdle(10, vi.fn())
    vi.advanceTimersByTime(5 * 60_000)
    window.dispatchEvent(new Event('keydown'))
    expect(Number(localStorage.getItem(KEY))).toBe(Date.now())
    stop()
  })
})
