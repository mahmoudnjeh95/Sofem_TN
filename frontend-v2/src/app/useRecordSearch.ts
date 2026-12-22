import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, getSession } from '../lib/api'
import { visibleGroups } from './nav'

export type RecordHit = { id: string; kind: 'client' | 'devis' | 'commande' | 'facture' | 'of' | 'bl' | 'bc' | 'br' | 'fa' | 'supplier' | 'product' | 'material'; label: string; sub: string; path: string }

type Row = Record<string, any>
const arr = (d: unknown): Row[] => (Array.isArray(d) ? (d as Row[]) : Array.isArray((d as Row | null)?.items) ? (d as Row).items : [])
const has = (q: string, ...vals: unknown[]) => vals.some((v) => String(v ?? '').toLowerCase().includes(q))

/**
 * Cross-module record search for the command palette. The backend has no global search endpoint, so it
 * fans out to the existing list endpoints (server-side `search` where available, client-side filter
 * otherwise). Endpoints the role may not read simply contribute nothing.
 */
/** Lists without a server-side search: searched here, only for the pages this role can open. */
const EXTRA: { nav: string; kind: RecordHit['kind']; path: string; label: (r: Row) => string; sub: (r: Row) => string; fields: (r: Row) => unknown[]; to: (r: Row) => string }[] = [
  { nav: 'delivery', kind: 'bl', path: '/api/bl', label: (r) => r.numero ?? r.bl_numero, sub: (r) => r.client_nom ?? r.destinataire ?? '', fields: (r) => [r.numero, r.bl_numero, r.client_nom, r.destinataire], to: (r) => `/sales/delivery/${r.id}` },
  { nav: 'purchaseOrders', kind: 'bc', path: '/api/achats/bc', label: (r) => r.numero, sub: (r) => r.fournisseur ?? '', fields: (r) => [r.numero, r.fournisseur], to: (r) => `/purchasing/orders/${r.id}` },
  { nav: 'receipts', kind: 'br', path: '/api/achats/br', label: (r) => r.numero, sub: (r) => r.fournisseur ?? '', fields: (r) => [r.numero, r.bc_numero, r.fournisseur], to: (r) => `/purchasing/receipts/${r.id}` },
  { nav: 'purchaseInvoices', kind: 'fa', path: '/api/achats/fa', label: (r) => r.fa_numero ?? r.numero, sub: (r) => r.fournisseur ?? '', fields: (r) => [r.numero, r.fa_numero, r.fournisseur], to: (r) => `/purchasing/invoices/${r.id}` },
  { nav: 'suppliers', kind: 'supplier', path: '/api/fournisseurs', label: (r) => r.nom, sub: (r) => r.telephone ?? '', fields: (r) => [r.nom, r.code, r.matricule_fiscal, r.telephone], to: () => '/purchasing/suppliers' },
  { nav: 'products', kind: 'product', path: '/api/produits', label: (r) => r.nom, sub: (r) => r.code ?? '', fields: (r) => [r.nom, r.code], to: (r) => `/stock/products?edit=${r.id}` },
  { nav: 'materials', kind: 'material', path: '/api/materiaux', label: (r) => r.nom, sub: (r) => r.code ?? '', fields: (r) => [r.nom, r.code], to: (r) => `/stock/materials?m=${r.id}` },
]

export type ListLoader = (path: string) => Promise<unknown>

export async function searchRecords(term: string, signal?: AbortSignal, load: ListLoader = (path) => api<unknown>(path, { signal })): Promise<RecordHit[]> {
  const q = term.trim().toLowerCase()
  const get = (path: string, params: Record<string, string | number> = {}) => api<unknown>(path, { params, signal }).then(arr, () => [] as Row[])
  const [devis, commandes, factures, clients, ofs] = await Promise.all([
    get('/api/devis', { search: term, limit: 5 }),
    get('/api/commandes-client', { search: term, limit: 5 }),
    get('/api/factures', { search: term, limit: 5 }),
    get('/api/clients'),
    get('/api/of', { limit: 500 }),
  ])
  const open = new Set(visibleGroups(getSession()?.role ?? '').flatMap((g) => g.items.flatMap((e) => (e.tabs ?? [e as { id: string }]).map((i) => i.id))))
  const extra = await Promise.all(EXTRA.filter((x) => open.has(x.nav)).map((x) => load(x.path).then(arr, () => [] as Row[]).then((rows) => rows
    .filter((r) => has(q, ...x.fields(r))).slice(0, 3).map((r): RecordHit => ({ id: `${x.kind}-${r.id}`, kind: x.kind, label: String(x.label(r)), sub: String(x.sub(r)), path: x.to(r) })))))
  return [
    ...clients.filter((c) => has(q, c.nom, c.code, c.matricule_fiscal)).slice(0, 5).map((c): RecordHit => ({ id: `client-${c.id}`, kind: 'client', label: c.nom, sub: c.code ?? '', path: `/sales/customers/${c.id}` })),
    ...devis.slice(0, 5).map((d): RecordHit => ({ id: `devis-${d.id}`, kind: 'devis', label: d.numero, sub: d.client_name ?? '', path: `/sales/quotes/${d.id}` })),
    ...commandes.slice(0, 5).map((d): RecordHit => ({ id: `cmd-${d.id}`, kind: 'commande', label: d.numero, sub: d.client_name ?? '', path: `/sales/orders/${d.id}` })),
    ...factures.slice(0, 5).map((d): RecordHit => ({ id: `fac-${d.id}`, kind: 'facture', label: d.numero, sub: d.client_name ?? '', path: `/sales/invoices/${d.id}` })),
    ...ofs.filter((o) => has(q, o.numero, o.produit_nom, o.client_nom)).slice(0, 5).map((o): RecordHit => ({ id: `of-${o.id}`, kind: 'of', label: o.numero, sub: [o.produit_nom, o.client_nom].filter(Boolean).join(' · '), path: `/production/work-orders/${o.id}` })),
    ...extra.flat(),
  ]
}

export function useRecordSearch(term: string, enabled: boolean) {
  const t = term.trim()
  const qc = useQueryClient()
  // Whole lists are reused for a minute, so typing does not download them again and again.
  const load: ListLoader = (path) => qc.fetchQuery({ queryKey: ['palette-list', path], queryFn: () => api<unknown>(path), staleTime: 60_000, retry: false })
  return useQuery({
    queryKey: ['palette-search', t],
    queryFn: ({ signal }) => searchRecords(t, signal, load),
    enabled: enabled && t.length >= 2,
    staleTime: 30_000,
  })
}

const KEY = 'sofem-recent-records'
export const readRecentRecords = (): RecordHit[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as RecordHit[] } catch { return [] }
}
export function recordRecentRecord(h: RecordHit) {
  try { localStorage.setItem(KEY, JSON.stringify([h, ...readRecentRecords().filter((x) => x.id !== h.id)].slice(0, 5))) } catch { /* best effort */ }
}
