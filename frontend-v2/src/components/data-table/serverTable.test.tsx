import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../lib/queryClient'
import { apiWithMeta } from '../../lib/api'
import { DataTable } from './DataTable'
import { useServerList } from './serverTable'
import type { Col } from './tableLogic'

type R = { id: number; name: string; city: string }
const cols: Col<R>[] = [
  { id: 'name', header: 'Nom', accessor: (r) => r.name },
  { id: 'city', header: 'Ville', accessor: (r) => r.city },
]
const ALL: R[] = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, name: `Client ${String(i + 1).padStart(2, '0')}`, city: i % 2 ? 'Tunis' : 'Sfax' }))
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

let urls: string[]
beforeEach(() => {
  localStorage.clear()
  urls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url)
    const u = new URL(url, 'http://x')
    const search = (u.searchParams.get('search') ?? '').toLowerCase()
    const city = u.searchParams.get('city')
    let rows = ALL.filter((r) => r.name.toLowerCase().includes(search) && (!city || r.city === city))
    if (u.searchParams.get('sort') === 'name' && u.searchParams.get('dir') === 'desc') rows = [...rows].reverse()
    const limit = Number(u.searchParams.get('limit') ?? 1000), offset = Number(u.searchParams.get('offset') ?? 0)
    return new Response(JSON.stringify(rows.slice(offset, offset + limit)), { status: 200, headers: { 'content-type': 'application/json', 'X-Total-Count': String(rows.length) } })
  }))
})
afterEach(() => vi.unstubAllGlobals())

function Harness() {
  const { data, isLoading, serverPaging } = useServerList<R>('things', '/api/things', 'things', { sortable: ['name'] })
  return <DataTable id="things" rows={data ?? []} columns={cols} getRowId={(r) => r.id} loading={isLoading} serverPaging={serverPaging}
    facets={[{ id: 'city', label: 'Ville', accessor: (r) => r.city, options: ['Sfax', 'Tunis'] }]} />
}
const mount = () => render(<QueryClientProvider client={createQueryClient({ retry: false })}><Harness /></QueryClientProvider>)
const last = () => new URL(urls[urls.length - 1], 'http://x').searchParams

test('apiWithMeta exposes X-Total-Count', async () => {
  const r = await apiWithMeta<R[]>('/api/things', { params: { limit: 2 } })
  expect(r.data).toHaveLength(2)
  expect(r.total).toBe(60)
})

test('asks the API for one page and shows the total from the header', async () => {
  mount()
  expect(await screen.findByText('Client 01')).toBeInTheDocument()
  expect(last().get('limit')).toBe('25')
  expect(last().get('offset')).toBe('0')
  expect(bodyRows()).toHaveLength(25)
  expect(screen.getByText('Page 1 sur 3')).toBeInTheDocument()
  expect(screen.getByText('60 lignes')).toBeInTheDocument()
})

test('next page requests the next offset', async () => {
  const u = userEvent.setup()
  mount()
  await screen.findByText('Client 01')
  await u.click(screen.getByRole('button', { name: 'Page suivante' }))
  expect(await screen.findByText('Client 26')).toBeInTheDocument()
  expect(last().get('offset')).toBe('25')
  expect(screen.getByText('Page 2 sur 3')).toBeInTheDocument()
})

test('keeps the previous rows on screen while the next page loads', async () => {
  const u = userEvent.setup()
  mount()
  await screen.findByText('Client 01')
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  const real = (globalThis.fetch as unknown as (u: string) => Promise<Response>)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => { await gate; return real(url) }))
  await u.click(screen.getByRole('button', { name: 'Page suivante' }))
  expect(screen.getByText('Client 01')).toBeInTheDocument() // no flash of skeletons
  expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
  release()
  expect(await screen.findByText('Client 26')).toBeInTheDocument()
})

test('search is sent to the API (debounced) and resets to page 1', async () => {
  const u = userEvent.setup()
  mount()
  await screen.findByText('Client 01')
  await u.click(screen.getByRole('button', { name: 'Page suivante' }))
  await screen.findByText('Client 26')
  await u.type(screen.getByRole('textbox', { name: 'Rechercher dans le tableau…' }), 'client 07')
  await waitFor(() => expect(last().get('search')).toBe('client 07'))
  expect(last().get('offset')).toBe('0')
  expect(await screen.findByText('Client 07')).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(1)
  expect(urls.filter((x) => x.includes('search=')).length).toBeLessThan(4) // typing did not fire one call per key
})

test('facet and sort become query params; only whitelisted columns sort', async () => {
  const u = userEvent.setup()
  mount()
  await screen.findByText('Client 01')
  expect(screen.queryByRole('button', { name: 'Ville' })).not.toBeInTheDocument() // not sortable on the server
  await u.click(screen.getByRole('button', { name: 'Nom' }))
  await waitFor(() => expect(last().get('sort')).toBe('name'))
  expect(last().get('dir')).toBe('asc')
  await u.click(screen.getByRole('button', { name: 'Nom' }))
  await waitFor(() => expect(last().get('dir')).toBe('desc'))
  await u.click(screen.getByLabelText('Ville'))
  await u.click(screen.getByRole('option', { name: 'Tunis' }))
  await waitFor(() => expect(last().get('city')).toBe('Tunis'))
  expect(screen.getByText('30 lignes')).toBeInTheDocument()
})

test('client mode is untouched when serverPaging is not given', () => {
  render(<DataTable id="c" rows={ALL} columns={cols} getRowId={(r) => r.id} />)
  expect(bodyRows()).toHaveLength(25)
  expect(screen.getByRole('button', { name: 'Ville' })).toBeInTheDocument()
})

test('coming back to the list asks the API for the same search, sort and page', async () => {
  const u = userEvent.setup()
  const v = mount()
  await screen.findByText('Client 01')
  await u.click(screen.getByRole('button', { name: 'Nom' }))
  await u.type(screen.getByRole('textbox', { name: /Rechercher/ }), 'Client')
  await waitFor(() => expect(last().get('search')).toBe('Client'))
  await u.click(screen.getByRole('button', { name: 'Page suivante' }))
  await screen.findByText('Client 26')
  v.unmount(); urls = []
  mount()
  expect(await screen.findByText('Client 26')).toBeInTheDocument()
  expect(urls).toHaveLength(1)
  expect([last().get('search'), last().get('sort'), last().get('offset')]).toEqual(['Client', 'name', '25'])
  expect(screen.getByRole('textbox', { name: /Rechercher/ })).toHaveValue('Client')
})
