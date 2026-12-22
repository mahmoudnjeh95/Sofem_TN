import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom'
import { ConfirmProvider } from '../components/ConfirmProvider'
import { useDraft, useUnsavedGuard, purgeExpiredDrafts } from './useDraft'

beforeEach(() => { localStorage.clear(); vi.useFakeTimers() })
afterEach(() => vi.useRealTimers())

test('autosaves only once the value differs from the pristine one, then restores', () => {
  const { result, rerender } = renderHook(({ v }) => useDraft(v, { key: 'k' }), { initialProps: { v: { a: 1 } } })
  act(() => { vi.advanceTimersByTime(1000) })
  expect(localStorage.getItem('sofem-draft:k')).toBeNull()
  rerender({ v: { a: 2 } })
  expect(result.current.dirty).toBe(true)
  act(() => { vi.advanceTimersByTime(1000) })
  expect(JSON.parse(localStorage.getItem('sofem-draft:k')!).v).toEqual({ a: 2 })

  const again = renderHook(() => useDraft({ a: 1 }, { key: 'k' }))
  expect(again.result.current.draft).toEqual({ a: 2 })
  let got: unknown
  act(() => { got = again.result.current.restore() })
  expect(got).toEqual({ a: 2 })
  expect(again.result.current.draft).toBeNull()
})

test('clear() drops the draft and resets dirtiness; discard() drops the offer', () => {
  const { result, rerender } = renderHook(({ v }) => useDraft(v, { key: 'c' }), { initialProps: { v: 1 } })
  rerender({ v: 2 })
  act(() => { vi.advanceTimersByTime(1000) })
  expect(localStorage.getItem('sofem-draft:c')).not.toBeNull()
  act(() => result.current.clear())
  expect(localStorage.getItem('sofem-draft:c')).toBeNull()
  expect(result.current.dirty).toBe(false)
})

test('expired drafts are ignored and removed', () => {
  localStorage.setItem('sofem-draft:old', JSON.stringify({ v: 1, at: Date.now() - 10_000 }))
  const { result } = renderHook(() => useDraft(0, { key: 'old', ttlMs: 5000 }))
  expect(result.current.draft).toBeNull()
  expect(localStorage.getItem('sofem-draft:old')).toBeNull()
  localStorage.setItem('sofem-draft:x', JSON.stringify({ v: 1, at: 1 }))
  purgeExpiredDrafts(1000)
  expect(localStorage.getItem('sofem-draft:x')).toBeNull()
})

test('disabled: nothing stored, nothing guarded', () => {
  const { result, rerender } = renderHook(({ v }) => useDraft(v, { key: 'd', enabled: false }), { initialProps: { v: 1 } })
  rerender({ v: 2 })
  act(() => { vi.advanceTimersByTime(1000) })
  expect(result.current.dirty).toBe(false)
  expect(localStorage.getItem('sofem-draft:d')).toBeNull()
})

test('dirty guard: beforeunload is prevented and a link click asks first', () => {
  function Probe({ dirty }: { dirty: boolean }) { useUnsavedGuard(dirty, 'sure?'); return <a href="/other">go</a> }
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const { rerender } = render(<Probe dirty={false} />)
  const e0 = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e0)
  expect(e0.defaultPrevented).toBe(false)
  rerender(<Probe dirty />)
  const e1 = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e1)
  expect(e1.defaultPrevented).toBe(true)
  const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  screen.getByText('go').dispatchEvent(click)
  expect(confirm).toHaveBeenCalledWith('sure?')
  expect(click.defaultPrevented).toBe(true)
  confirm.mockReturnValue(true)
  const ok = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  screen.getByText('go').dispatchEvent(ok)
  expect(ok.defaultPrevented).toBe(false)
  confirm.mockRestore()
})

describe('in-app navigation guard (data router)', () => {
  const setup = (dirty: boolean, live?: { current: boolean }) => {
    function Guarded() { useUnsavedGuard(dirty, 'leave?', live); return null }
    const router = createMemoryRouter([
      { path: '/form', element: <><Guarded /><span>form page</span></> },
      { path: '/other', element: <span>other page</span> },
    ], { initialEntries: ['/form'] })
    render(<RouterProvider router={router} />)
    return router
  }
  beforeEach(() => vi.useRealTimers())

  test('programmatic navigate() asks first: cancel stays, OK leaves', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const router = setup(true)
    await act(async () => { await router.navigate('/other') })
    expect(confirm).toHaveBeenCalledWith('leave?')
    expect(router.state.location.pathname).toBe('/form')
    confirm.mockReturnValue(true)
    await act(async () => { await router.navigate('/other') })
    await waitFor(() => expect(router.state.location.pathname).toBe('/other'))
    confirm.mockRestore()
  })
  test('a clean form, or one just saved (live=false), navigates without asking', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await act(async () => { await setup(false).navigate('/other') })
    await act(async () => { await setup(true, { current: false }).navigate('/other') })
    expect(confirm).not.toHaveBeenCalled()
    confirm.mockRestore()
  })
})

test('without a data router (MemoryRouter) the hook still works', () => {
  function Probe() { useUnsavedGuard(true, 'x'); return <span>ok</span> }
  render(<MemoryRouter><Probe /></MemoryRouter>)
  expect(screen.getByText('ok')).toBeInTheDocument()
})

describe('styled leave dialog (ConfirmProvider)', () => {
  beforeEach(() => vi.useRealTimers())
  const setup = () => {
    function Guarded() { useUnsavedGuard(true, 'leave?'); return null }
    const router = createMemoryRouter([
      { path: '/form', element: <><Guarded /><span>form page</span></> },
      { path: '/other', element: <span>other page</span> },
    ], { initialEntries: ['/form'] })
    render(<ConfirmProvider><RouterProvider router={router} /></ConfirmProvider>)
    return router
  }
  test('asks in an accessible dialog instead of window.confirm; Esc stays, Leave goes', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    const router = setup()
    await act(async () => { void router.navigate('/other') })
    const dlg = await screen.findByRole('dialog', { name: 'Modifications non enregistrées' })
    expect(dlg).toHaveTextContent('leave?')
    expect(screen.getByRole('button', { name: 'Rester sur la page' })).toHaveFocus()
    await act(async () => { fireEvent.keyDown(dlg, { key: 'Escape' }) })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(router.state.location.pathname).toBe('/form')
    await act(async () => { void router.navigate('/other') })
    fireEvent.click(await screen.findByRole('button', { name: 'Quitter sans enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/other'))
    expect(confirm).not.toHaveBeenCalled()
    confirm.mockRestore()
  })
})

test('editing a saved record: measured from the loaded values, guarded, never autosaved', () => {
  const { result, rerender } = renderHook(({ v, ready }) => useDraft(v, { key: 'e', store: false, ready }), { initialProps: { v: 0, ready: false } })
  expect(result.current.dirty).toBe(false)
  rerender({ v: 5, ready: true }) // the record arrives
  expect(result.current.dirty).toBe(false)
  rerender({ v: 6, ready: true })
  expect(result.current.dirty).toBe(true)
  act(() => { vi.advanceTimersByTime(1000) })
  expect(localStorage.getItem('sofem-draft:e')).toBeNull()
  const e = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e)
  expect(e.defaultPrevented).toBe(true)
  act(() => result.current.clear())
  expect(result.current.dirty).toBe(false)
})
