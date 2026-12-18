import { num } from '../analytics/chartKit'

export type Totals = { revenue: number; materials: number; labour: number; subcontracting: number; overhead: number; margin: number; margin_pct: number | null }
export type Product = { nom: string; nb_ofs: number; qte: number; revenue: number; materials: number; labour: number; subcontracting: number; overhead: number; margin: number; margin_pct: number | null }
export type Client = { id: number; nom: string; revenue: number; outstanding: number; overdue: number; margin: number | null; margin_pct: number | null; avg_delay_days: number | null }
export type Action = { kind: string; severity: 'high' | 'medium' | 'low'; impact: number; link: string; params: Record<string, string | number> }
export type Profit = { products: Product[]; clients: Client[]; totals: Totals; pareto_clients: ParetoRow[]; pareto_products: ParetoRow[]; actions: Action[] }
export type ParetoRow = { nom: string; revenue: number; cum_pct: number }
export type Ageing = { bucket: string; amount: number; nb: number }
export type Machine = { id: number; code: string; nom: string; atelier: string; etat: string; ops_30d: number; ops_running: number; breakdowns_90d: number }
export type Operations = {
  ageing: Ageing[]
  delivery: { on_time_pct: number | null; completed_90d: number; late_open: number; late_open_value: number; late_list: { numero: string; produit: string; client: string; days_late: number; value: number }[] }
  machines: Machine[]
}

/** Revenue → costs → margin as floating bars: each step has an invisible `base` and a visible `value`. */
export function waterfall(t: Totals, labels: Record<'revenue' | 'materials' | 'labour' | 'subcontracting' | 'overhead' | 'margin', string>) {
  const steps = [
    { key: 'revenue', label: labels.revenue, base: 0, value: num(t.revenue), kind: 'total' },
  ] as { key: string; label: string; base: number; value: number; kind: 'total' | 'cost' }[]
  let level = num(t.revenue)
  for (const k of ['materials', 'labour', 'subcontracting', 'overhead'] as const) {
    const v = Math.max(num(t[k]), 0)
    level -= v
    steps.push({ key: k, label: labels[k], base: Math.max(level, 0), value: v, kind: 'cost' })
  }
  steps.push({ key: 'margin', label: labels.margin, base: 0, value: Math.max(level, 0), kind: 'total' })
  return steps
}

export type Scenario = { price: number; materials: number; labour: number; volume: number; payDays: number }
export const NEUTRAL: Scenario = { price: 0, materials: 0, labour: 0, volume: 0, payDays: 0 }

/** What-if on the last 12 months: prices, input costs, volume (percent) and payment delay (days). Overhead stays fixed. */
export function simulate(t: Totals, dso: number, s: Scenario) {
  const v = 1 + s.volume / 100
  const revenue = num(t.revenue) * (1 + s.price / 100) * v
  const cost = (num(t.materials) * (1 + s.materials / 100) + num(t.labour) * (1 + s.labour / 100) + num(t.subcontracting)) * v + num(t.overhead)
  const base = num(t.revenue) - (num(t.materials) + num(t.labour) + num(t.subcontracting) + num(t.overhead))
  const margin = revenue - cost
  const tiedCash = (revenue / 365) * Math.max(dso + s.payDays, 0)
  const tiedCash0 = (num(t.revenue) / 365) * Math.max(dso, 0)
  return { revenue, margin, marginPct: revenue > 0 ? (100 * margin) / revenue : null, dMargin: margin - base, tiedCash, dTiedCash: tiedCash - tiedCash0 }
}

/** Amount-weighted average days-to-pay across clients (days sales outstanding proxy). */
export function weightedDelay(clients: Client[]): number {
  let w = 0, s = 0
  for (const c of clients) {
    if (c.avg_delay_days == null) continue
    w += num(c.revenue); s += num(c.revenue) * num(c.avg_delay_days)
  }
  return w > 0 ? s / w : 0
}

/** Risk 0..1 for a client bubble: late payment and overdue weight. */
export function clientRisk(c: Client): number {
  const overdue = num(c.revenue) > 0 ? Math.min(num(c.overdue) / num(c.revenue), 1) : 0
  const delay = Math.min(num(c.avg_delay_days) / 90, 1)
  return Math.min(1, 0.6 * overdue * 2 + 0.4 * delay)
}

export type MachineTone = 'down' | 'maintenance' | 'running' | 'idle'
export const TONE_COLOR: Record<MachineTone, string> = { running: '#2f9e6e', idle: '#8a8f98', maintenance: '#e0a31a', down: '#d94b4b' }
export function machineTone(m: Machine): MachineTone {
  const e = (m.etat || '').toUpperCase()
  if (e.includes('PANNE') || e.includes('HORS') || e.includes('ARRET')) return 'down'
  if (e.includes('MAINT')) return 'maintenance'
  return num(m.ops_running) > 0 ? 'running' : 'idle'
}

// ── Cash forecast ────────────────────────────────────────────────────────────────────────────────
export type Echeancier = { solde_actuel: number; semaines: { semaine: string; entrees: number; sorties: number; solde_projete: number }[] }
export type CashPoint = { week: string; scheduled: number; prudent: number }

const mondayOf = (d: Date) => { const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x }
const iso = (d: Date) => d.toISOString().slice(0, 10)

/**
 * Weekly balance for `horizon` weeks from the treasury schedule (what is due, week by week).
 * `scheduled`: everything arrives and leaves on its due date (overdue items land this week).
 * `prudent`: customer money arrives `slipDays` late and `haircutPct` % of it never comes in this window; payments go out on time.
 */
export function cashForecast(e: Echeancier, slipDays: number, haircutPct: number, today = new Date(), horizon = 13) {
  const start = mondayOf(today)
  const idx = (s: string) => (s === 'EN_RETARD' ? 0 : Math.round((Date.parse(`${s}T00:00:00Z`) - start.getTime()) / (7 * 86400000)))
  const inS = new Array(horizon).fill(0), inP = new Array(horizon).fill(0), out = new Array(horizon).fill(0)
  const shift = Math.ceil(Math.max(slipDays, 0) / 7), keep = 1 - Math.min(Math.max(haircutPct, 0), 100) / 100
  for (const w of e.semaines) {
    const i = Math.max(0, idx(w.semaine))
    if (i < horizon) { inS[i] += num(w.entrees); out[i] += num(w.sorties) }
    if (i + shift < horizon) inP[i + shift] += num(w.entrees) * keep
    if (i >= horizon) continue
  }
  let a = num(e.solde_actuel), b = a
  const points: CashPoint[] = []
  for (let i = 0; i < horizon; i++) {
    a += inS[i] - out[i]; b += inP[i] - out[i]
    const d = new Date(start); d.setUTCDate(d.getUTCDate() + 7 * i)
    points.push({ week: iso(d), scheduled: Math.round(a), prudent: Math.round(b) })
  }
  const neg = points.find((p) => p.prudent < 0) ?? null
  return { points, firstNegative: neg, lowest: points.reduce((m, p) => Math.min(m, p.prudent), Infinity) }
}

// ── Money flow (Sankey) ──────────────────────────────────────────────────────────────────────────
export function moneyFlow(t: Totals, labels: Record<'revenue' | 'materials' | 'labour' | 'subcontracting' | 'overhead' | 'margin', string>) {
  const parts = (['materials', 'labour', 'subcontracting', 'overhead'] as const).map((k) => ({ k, v: Math.max(num(t[k]), 0) })).filter((p) => p.v > 0)
  const margin = Math.max(num(t.revenue) - parts.reduce((s, p) => s + p.v, 0), 0)
  const targets = [...parts, ...(margin > 0 ? [{ k: 'margin' as const, v: margin }] : [])]
  if (num(t.revenue) <= 0 || targets.length === 0) return null
  return {
    nodes: [{ name: labels.revenue, key: 'revenue' }, ...targets.map((p) => ({ name: labels[p.k], key: p.k }))],
    links: targets.map((p, i) => ({ source: 0, target: i + 1, value: Math.round(p.v) })),
  }
}

// ── Capacity ─────────────────────────────────────────────────────────────────────────────────────
export type Capacity = {
  week_start: string; weeks: number; hours_per_week: number
  machines: { id: number; nom: string; atelier: string; load: number[]; hours: number[] }[]
  at_risk: { numero: string; produit: string; client: string; date_echeance: string; value: number; machine: string; load: number }[]
  overloaded_cells: number
}
export type LoadTone = 'none' | 'ok' | 'busy' | 'over'
export const loadTone = (pct: number): LoadTone => (pct <= 0 ? 'none' : pct <= 70 ? 'ok' : pct <= 100 ? 'busy' : 'over')
/** Monday of week `i` after `start` (ISO date), as dd/mm for a column header. */
export function weekLabel(start: string, i: number): string {
  const d = new Date(`${start}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 7 * i)
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

// ── Scrap ────────────────────────────────────────────────────────────────────────────────────────
export type Scrap = {
  total_cost: number; scrap_rate_pct: number | null; scrap_units: number
  by_product: { nom: string; units: number; cost: number; rate_pct: number | null }[]
  by_month: { mois: string; cost: number }[]
  by_defect: { defect: string; n: number }[]
}
