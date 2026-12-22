import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createQueryClient } from '../lib/queryClient'

type Call = { method: string; path: string; url: string; body: any; headers: Record<string, string> }
type Handler = (call: Call) => unknown | Response | Promise<unknown | Response>
export type Routes = Record<string, Handler | unknown>

/** Stub fetch with `"METHOD /path"` routes (query string ignored when matching). Returns the call log. */
export function mockApi(routes: Routes) {
  const calls: Call[] = []
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = (init.method ?? 'GET').toUpperCase()
    const path = String(url).split('?')[0]
    const call: Call = { method, path, url: String(url), headers: { ...((init.headers as Record<string, string>) ?? {}) }, body: init.body instanceof FormData ? Object.fromEntries(init.body.entries()) : init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    const key = `${method} ${path}`
    const hit = Object.keys(routes).find((k) => k === key) ?? Object.keys(routes).find((k) => k.endsWith('*') && key.startsWith(k.slice(0, -1)))
    if (!hit) return new Response(JSON.stringify({ error: `no mock for ${key}` }), { status: 404 })
    const h = routes[hit]
    const out = await (typeof h === 'function' ? (h as Handler)(call) : h)
    if (out instanceof Response) return out
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fn)
  return calls
}

export const fail = (status: number, error: string, code?: string) =>
  new Response(JSON.stringify({ ok: false, error, detail: error, ...(code ? { code } : {}) }), { status, headers: { 'content-type': 'application/json' } })

export function renderWithProviders(ui: ReactElement, route = '/') {
  return render(
    <QueryClientProvider client={createQueryClient({ retry: false })}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}
