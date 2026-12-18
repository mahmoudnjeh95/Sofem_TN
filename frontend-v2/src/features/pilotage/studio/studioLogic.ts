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
