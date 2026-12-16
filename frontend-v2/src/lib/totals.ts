export type Rates = { tva: number; fodec: number; timbre: number }
export type Totals = { ht: number; fodec: number; tva: number; timbre: number; ttc: number }

/** Half-up to the millime on the decimal value (12.5 × 176.463 = 2 205.7875 → 2 205.788), like the server's Decimal. */
export const r3 = (n: number) => Math.round(Number((n * 1000).toPrecision(15))) / 1000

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

export type DocLine = { ht: number; taux_tva?: number | string | null; soumis_fodec?: boolean }
export type DocTotals = Totals & { recap: { taux: number; base: number; tva: number }[] }
type ClientRegime = { regime_tva?: string | null; tva_defaut?: number | string | null } | null | undefined

/** Mirrors backend `fiscal.totaux_document`: each line keeps its own VAT rate (customer rate,
 *  else product rate, else company rate; 0 for an exempt / suspended / export customer) and its
 *  FODEC flag; FODEC and VAT are computed per rate on the summed bases; export: no FODEC, no stamp. */
export function computeDocTotals(lines: DocLine[], rates: Rates, client?: ClientRegime): DocTotals {
  const regime = String(client?.regime_tva ?? '').toUpperCase()
  const sansTva = SANS_TVA.includes(regime)
  const exportSale = regime === 'EXPORT'
  const own = client?.tva_defaut == null || client.tva_defaut === '' ? NaN : Number(client.tva_defaut)
  const groups = new Map<number, { ht: number; subj: number }>()
  let ht = 0
  for (const l of lines) {
    const lh = r3(l.ht || 0)
    const prod = l.taux_tva == null || l.taux_tva === '' ? NaN : Number(l.taux_tva)
    const taux = sansTva ? 0 : Number.isFinite(own) ? own : Number.isFinite(prod) ? prod : rates.tva
    const g = groups.get(taux) ?? { ht: 0, subj: 0 }
    g.ht += lh
    if (l.soumis_fodec && !exportSale) g.subj += lh
    groups.set(taux, g)
    ht += lh
  }
  let fodec = 0, tva = 0
  const recap = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([taux, g]) => {
    const f = r3(g.subj * rates.fodec / 100)
    const v = r3((g.ht + f) * taux / 100)
    fodec += f; tva += v
    return { taux, base: r3(g.ht + f), tva: v }
  })
  const timbre = exportSale ? 0 : rates.timbre
  return { ht: r3(ht), fodec: r3(fodec), tva: r3(tva), timbre, ttc: r3(ht + fodec + tva + timbre), recap }
}
