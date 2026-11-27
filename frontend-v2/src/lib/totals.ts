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

/** Read rates from `GET /api/settings/flat` (values may be strings). */
export function ratesFromSettings(flat: Record<string, unknown> | undefined): Rates {
  const f = flat ?? {}
  return {
    tva: num(f.tva_rate ?? f.tva_pourcentage, 19),
    fodec: num(f.fodec_rate, 1),
    timbre: num(f.timbre_montant, 1),
  }
}
