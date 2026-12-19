import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'

export type RecordHit = { id: string; kind: 'client' | 'devis' | 'commande' | 'facture' | 'of'; label: string; sub: string; path: string }

type Row = Record<string, any>
const arr = (d: unknown): Row[] => (Array.isArray(d) ? (d as Row[]) : Array.isArray((d as Row | null)?.items) ? (d as Row).items : [])
const has = (q: string, ...vals: unknown[]) => vals.some((v) => String(v ?? '').toLowerCase().includes(q))

/**
 * Cross-module record search for the command palette. The backend has no global search endpoint, so it
 * fans out to the existing list endpoints (server-side `search` where available, client-side filter
 * otherwise). Endpoints the role may not read simply contribute nothing.
 */
export async function searchRecords(term: string, signal?: AbortSignal): Promise<RecordHit[]> {
  const q = term.trim().toLowerCase()
  const get = (path: string, params: Record<string, string | number> = {}) => api<unknown>(path, { params, signal }).then(arr, () => [] as Row[])
  const [devis, commandes, factures, clients, ofs] = await Promise.all([
    get('/api/devis', { search: term, limit: 5 }),
    get('/api/commandes-client', { search: term, limit: 5 }),
    get('/api/factures', { search: term, limit: 5 }),
    get('/api/clients'),
    get('/api/of', { limit: 500 }),
  ])
  return [
    ...clients.filter((c) => has(q, c.nom, c.code, c.matricule_fiscal)).slice(0, 5).map((c): RecordHit => ({ id: `client-${c.id}`, kind: 'client', label: c.nom, sub: c.code ?? '', path: `/sales/customers/${c.id}` })),
    ...devis.slice(0, 5).map((d): RecordHit => ({ id: `devis-${d.id}`, kind: 'devis', label: d.numero, sub: d.client_name ?? d.client_nom ?? '', path: `/sales/quotes/${d.id}` })),
    ...commandes.slice(0, 5).map((d): RecordHit => ({ id: `cmd-${d.id}`, kind: 'commande', label: d.numero, sub: d.client_name ?? d.client_nom ?? '', path: `/sales/orders/${d.id}` })),
    ...factures.slice(0, 5).map((d): RecordHit => ({ id: `fac-${d.id}`, kind: 'facture', label: d.numero, sub: d.client_name ?? d.client_nom ?? '', path: `/sales/invoices/${d.id}` })),
    ...ofs.filter((o) => has(q, o.numero, o.produit_nom, o.client_nom)).slice(0, 5).map((o): RecordHit => ({ id: `of-${o.id}`, kind: 'of', label: o.numero, sub: [o.produit_nom, o.client_nom].filter(Boolean).join(' · '), path: `/production/work-orders/${o.id}` })),
  ]
}

export function useRecordSearch(term: string, enabled: boolean) {
  const t = term.trim()
  return useQuery({
    queryKey: ['palette-search', t],
    queryFn: ({ signal }) => searchRecords(t, signal),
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
