// Mirrors backend/routes/paie.py `_calc` and fiscal.calcul_irpp_mensuel: amounts in integer millimes,
// rounding half up like r3(). The server result stays the reference once a slip is saved.
export type SlipInput = { salaire_base: number; heures_sup: number; primes: number; indemnites: number; absences: number; irpp: number; autres_retenues: number; avances: number; css?: number }
export type SlipCalc =
  | { ok: true; brut: number; cnss_salarie: number; irpp: number; css: number; net_a_payer: number; cnss_patronal: number }
  | { ok: false; error: 'negBrut' | 'negNet' }
/** Automatic IRPP: the scale settings and the employee's family situation. Absent = IRPP typed by hand. */
export type IrppAuto = {
  irpp_frais_pro_taux: number; irpp_frais_pro_plafond: number; irpp_deduction_chef_famille: number; irpp_deduction_enfant: number; css_taux: number
  chef_famille: boolean; nb_enfants: number
}

export const toM = (v: unknown) => Math.round((Number(v) || 0) * 1000)
const fromM = (m: number) => m / 1000
/** round(n / d) half up, n >= 0 */
const half = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d))
const pct = (brutM: number, rate: number) => half(brutM * Math.round(rate * 100), 10000)

/** Annual scale in force from 2025 (finance law 2025), in dinars: [upper bound, rate %]. */
export const BAREME_IRPP: [number | null, number][] = [[5000, 0], [10000, 15], [20000, 25], [30000, 30], [40000, 33], [50000, 36], [70000, 38], [null, 40]]

/** Annual IRPP (millimes, unrounded) on an annual taxable income in millimes. */
export function irppAnnuelM(revM: number): number {
  let impot = 0
  let prev = 0
  for (const [plafond, taux] of BAREME_IRPP) {
    const capM = plafond === null ? Infinity : plafond * 1000
    const haut = Math.min(revM, capM)
    if (haut > prev) impot += ((haut - prev) * taux) / 100
    if (plafond === null || revM <= capM) break
    prev = capM
  }
  return impot
}

export function irppMensuel(brutM: number, cnssM: number, a: IrppAuto): { irpp: number; css: number } {
  const annuel = Math.max(brutM - cnssM, 0) * 12
  const frais = Math.min((annuel * a.irpp_frais_pro_taux) / 100, a.irpp_frais_pro_plafond * 1000)
  const ded = (a.chef_famille ? a.irpp_deduction_chef_famille * 1000 : 0) + a.irpp_deduction_enfant * 1000 * Math.min(Math.max(a.nb_enfants || 0, 0), 4)
  const imposable = Math.max(annuel - frais - ded, 0)
  const css = imposable > (BAREME_IRPP[0][0] as number) * 1000 ? (imposable * a.css_taux) / 100 / 12 : 0
  return { irpp: Math.round(irppAnnuelM(imposable) / 12), css: Math.round(css) }
}

export function calcSlip(s: SlipInput, tauxSalarie: number, tauxPatronal: number, auto?: IrppAuto): SlipCalc {
  const brut = toM(s.salaire_base) + toM(s.heures_sup) + toM(s.primes) + toM(s.indemnites) - toM(s.absences)
  if (brut < 0) return { ok: false, error: 'negBrut' }
  const cnss = pct(brut, tauxSalarie)
  const { irpp, css } = auto ? irppMensuel(brut, cnss, auto) : { irpp: toM(s.irpp), css: toM(s.css) }
  const net = brut - cnss - irpp - css - toM(s.autres_retenues) - toM(s.avances)
  if (net < 0) return { ok: false, error: 'negNet' }
  return { ok: true, brut: fromM(brut), cnss_salarie: fromM(cnss), irpp: fromM(irpp), css: fromM(css), net_a_payer: fromM(net), cnss_patronal: fromM(pct(brut, tauxPatronal)) }
}
