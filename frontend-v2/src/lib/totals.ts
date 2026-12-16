export type Rates = { tva: number; fodec: number; timbre: number }
export type Totals = { ht: number; fodec: number; tva: number; timbre: number; ttc: number }

const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000

/** Mirrors backend `_compute_totals`: FODEC on HT, TVA on (HT + FODEC), plus timbre; 3-decimal rounding. */
export function computeTotals(ht: number, rates: Rates): Totals {
  const h = r3(ht || 0)
  const fodec = r3(h * (rates.fodec / 100))
  const tva = r3((h + fodec) * (rates.tva / 100))
  return { ht: h, fodec, tva, timbre: rates.timbre, ttc: r3(h + fodec + tva + rates.timbre) }
}

const num = (v: unknown, d: number) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? n : d
}

const SANS_TVA = ['EXONERE', 'SUSPENSION', 'EXPORT']

/** Rates for a document of this customer: no VAT for an exempt / suspended / export regime,
 *  else the customer's own VAT rate, else the company rate (mirrors backend fiscal.client_tva). */
export function ratesForClient(rates: Rates, client?: { regime_tva?: string | null; tva_defaut?: number | string | null } | null): Rates {
  if (!client) return rates
  if (SANS_TVA.includes(String(client.regime_tva ?? '').toUpperCase())) return { ...rates, tva: 0 }
  const own = client.tva_defaut == null || client.tva_defaut === '' ? NaN : Number(client.tva_defaut)
  return Number.isFinite(own) ? { ...rates, tva: own } : rates
}

/** Read rates from `GET /api/settings/flat` (values may be strings). */
export function ratesFromSettings(flat: Record<string, unknown> | undefined): Rates {
  const f = flat ?? {}
  return {
    tva: num(f.tva_rate ?? f.tva_pourcentage, 19),
    fodec: num(f.fodec_rate, 1),
    timbre: num(f.timbre_montant, 1),
  }
}
