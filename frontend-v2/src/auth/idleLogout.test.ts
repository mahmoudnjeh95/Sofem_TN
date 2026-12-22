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
