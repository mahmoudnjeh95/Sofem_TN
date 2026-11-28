// Mirrors backend/routes/paie.py `_calc`: everything in integer millimes, rounding half up like r3().
export type SlipInput = { salaire_base: number; heures_sup: number; primes: number; indemnites: number; absences: number; irpp: number; autres_retenues: number; avances: number }
export type SlipCalc = { ok: true; brut: number; cnss_salarie: number; net_a_payer: number; cnss_patronal: number } | { ok: false; error: 'negBrut' | 'negNet' }

export const toM = (v: unknown) => Math.round((Number(v) || 0) * 1000)
const fromM = (m: number) => m / 1000
/** round(n / d) half up, n >= 0 */
const half = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d))
const pct = (brutM: number, rate: number) => half(brutM * Math.round(rate * 100), 10000)

export function calcSlip(s: SlipInput, tauxSalarie: number, tauxPatronal: number): SlipCalc {
  const brut = toM(s.salaire_base) + toM(s.heures_sup) + toM(s.primes) + toM(s.indemnites) - toM(s.absences)
  if (brut < 0) return { ok: false, error: 'negBrut' }
  const cnss = pct(brut, tauxSalarie)
  const net = brut - cnss - toM(s.irpp) - toM(s.autres_retenues) - toM(s.avances)
  if (net < 0) return { ok: false, error: 'negNet' }
  return { ok: true, brut: fromM(brut), cnss_salarie: fromM(cnss), net_a_payer: fromM(net), cnss_patronal: fromM(pct(brut, tauxPatronal)) }
}
