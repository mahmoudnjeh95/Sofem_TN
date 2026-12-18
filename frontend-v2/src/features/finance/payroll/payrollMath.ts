// Mirror of backend/payroll/engine.py (compute_slip) and fiscal.calcul_irpp_mensuel for the live
// preview of a draft slip. Amounts in integer millimes, rounding half up like r3(). Every rate, amount
// and the IRPP scale come from the slip's parameter set (Finance › Paramètres financiers, served by
// the API exactly as stored on the slip) — never from a constant here. Both engines are run on the
// shared fixtures frontend-v2/src/features/finance/payroll/fixtures/payroll_cases.json. The server result stays the reference.

/** A slip's parameters as the API serves them (payroll.params.to_json): decimals as strings,
 *  booleans, the IRPP scale as [[bound | null, rate], …]. */
export type SlipParams = Record<string, unknown>

export type SlipInput = {
  salaire_base: number; heures_sup: number; primes: number; indemnites: number; absences: number
  autres_retenues: number; avances: number; irpp?: number; css?: number; irpp_manuel?: boolean
  /** overtime typed in hours: amount = hours × hourly rate × (1 + majoration %) */
  hs_heures?: number; taux_horaire?: number; hs_majoration?: number
}
export type SlipResult = {
  heures_sup: number; brut: number; base_cnss: number; cnss: number; perte_emploi_salarie: number; cnss_salarie: number
  salaire_imposable: number; irpp: number; css: number; net_a_payer: number
  cnss_patronal_seul: number; perte_emploi_patronal: number; cnss_patronal: number; accident_travail: number
  tfp: number; foprolos: number; cout_total: number
}
export type SlipCalc = ({ ok: true } & SlipResult) | { ok: false; error: 'negBrut' | 'negNet' }
export type Famille = { chef_famille: boolean; nb_enfants: number }

export const toM = (v: unknown) => Math.round((Number(v) || 0) * 1000)
const fromM = (m: number) => m / 1000
/** round half up of a non-negative millime amount computed in floating point */
const r = (x: number) => Math.floor(x + 0.5 + 1e-9)

const has = (p: SlipParams, k: string) => p[k] !== undefined && p[k] !== null && p[k] !== ''
export const num = (p: SlipParams, k: string) => Number(p[k] ?? 0) || 0
export const bool = (p: SlipParams, k: string) => p[k] === true || p[k] === 'true' || p[k] === '1'
/** base (millimes) × rate % → millimes, rounded half up (rates up to 4 decimals, exact in integers) */
const pctM = (baseM: number, rate: number) => {
  const n = baseM * Math.round(rate * 10000)
  return n >= 0 ? Math.floor((2 * n + 1000000) / 2000000) : -Math.floor((2 * -n + 1000000) / 2000000)
}

export const REGIMES = ['48', '40', 'PARTIEL'] as const
export function regimeOf(emp: string | null | undefined, defaut: string | null | undefined): string {
  const x = String(emp ?? '').trim().toUpperCase()
  if ((REGIMES as readonly string[]).includes(x)) return x
  const d = String(defaut ?? '').trim().toUpperCase()
  return (REGIMES as readonly string[]).includes(d) ? d : '48'
}
const reference = (regime: string, defaut?: string | null) => (regime === '48' || regime === '40' ? regime : String(defaut ?? '') === '40' ? '40' : '48')
export const heuresMensuelles = (p: SlipParams, regime: string, tp = 100, defaut?: string | null) =>
  num(p, `heures_mensuelles_${reference(regime, defaut)}`) * (regime === 'PARTIEL' ? (Number(tp) || 100) / 100 : 1)
/** hourly rate (TND, unrounded) = contractual monthly base / monthly hours of the regime */
export const tauxHoraire = (base: number, p: SlipParams, regime: string, tp = 100, defaut?: string | null) => {
  const h = heuresMensuelles(p, regime, tp, defaut)
  return h > 0 ? (Number(base) || 0) / h : 0
}
export const majorationHs = (p: SlipParams, regime: string) =>
  num(p, regime === '48' ? 'maj_hs_48' : regime === '40' ? 'maj_hs_40_tranche1' : 'maj_hs_temps_partiel')

/** The IRPP scale of the slip, in millimes: [upper bound | null, rate %]. */
export function bareme(p: SlipParams): [number | null, number][] {
  const raw = (p.bareme_irpp ?? []) as [unknown, unknown][]
  return raw.map(([b, t]) => [b === null || b === undefined ? null : Number(b) * 1000, Number(t)])
}

/** Annual IRPP (millimes, unrounded) on an annual taxable income in millimes. */
export function irppAnnuelM(revM: number, scale: [number | null, number][]): number {
  let impot = 0
  let prev = 0
  for (const [plafond, taux] of scale) {
    const cap = plafond === null ? Infinity : plafond
    const haut = Math.min(revM, cap)
    if (haut > prev) impot += ((haut - prev) * taux) / 100
    if (plafond === null || revM <= cap) break
    prev = cap
  }
  return impot
}

/** Monthly IRPP and CSS (millimes). `excM`: the one-off part of the gross (bonuses, 13th month), taxed by
 *  annual regularisation (tax(12 × regular + one-off) − tax(12 × regular)), not multiplied by 12. */
export function irppMensuel(brutM: number, cnssM: number, p: SlipParams, f: Famille, excM = 0): { irpp: number; css: number } {
  const brut = Math.max(brutM, 0)
  const exc = Math.min(Math.max(excM, 0), brut)
  const cnssExc = brut > 0 ? (cnssM * exc) / brut : 0
  const baseMois = Math.max(brut - exc - (cnssM - cnssExc), 0)
  const excNet = Math.max(exc - cnssExc, 0)
  const scale = bareme(p)
  let ded = 0
  if (f.chef_famille) {
    // children are deducted only by the head of family (Code IRPP art. 40)
    ded += num(p, 'irpp_deduction_chef_famille') * 1000
    ded += num(p, 'irpp_deduction_enfant') * 1000 * Math.min(Math.max(f.nb_enfants || 0, 0), Math.trunc(num(p, 'irpp_enfants_max')))
  }
  const seuil = num(p, 'css_seuil_exoneration') * 1000
  const taxable = (annuel: number) => Math.max(annuel - Math.min((annuel * num(p, 'irpp_frais_pro_taux')) / 100, num(p, 'irpp_frais_pro_plafond') * 1000) - ded, 0)
  const cssOf = (imp: number) => (imp > seuil ? (imp * num(p, 'css_taux')) / 100 : 0)
  const reg = taxable(baseMois * 12)
  let irpp = irppAnnuelM(reg, scale) / 12
  let css = cssOf(reg) / 12
  if (excNet > 0) {
    const all = taxable(baseMois * 12 + excNet)
    irpp += irppAnnuelM(all, scale) - irppAnnuelM(reg, scale)
    css += cssOf(all) - cssOf(reg)
  }
  return { irpp: r(irpp), css: r(css) }
}

/** One slip, as backend payroll.engine.compute_slip. */
export function computeSlip(s: SlipInput, p: SlipParams, f: Famille, irppAuto = true): SlipCalc {
  let hsM = toM(s.heures_sup)
  if ((Number(s.hs_heures) || 0) > 0) hsM = r((Number(s.hs_heures) || 0) * (Number(s.taux_horaire) || 0) * (1 + (Number(s.hs_majoration) || 0) / 100) * 1000)
  const brut = toM(s.salaire_base) + hsM + toM(s.primes) + toM(s.indemnites) - toM(s.absences)
  if (brut < 0) return { ok: false, error: 'negBrut' }
  const baseCnss = has(p, 'cnss_plafond_mensuel') ? Math.min(brut, toM(p.cnss_plafond_mensuel)) : brut
  const cnss = pctM(baseCnss, num(p, 'cnss_salarie'))
  const perte = pctM(baseCnss, num(p, 'perte_emploi_salarie'))
  const deductible = bool(p, 'irpp_perte_emploi_deductible') ? cnss + perte : cnss
  const manual = !!s.irpp_manuel || !irppAuto
  const { irpp, css } = manual ? { irpp: toM(s.irpp), css: toM(s.css) } : irppMensuel(brut, deductible, p, f, toM(s.primes))
  const net = brut - cnss - perte - irpp - css - toM(s.autres_retenues) - toM(s.avances)
  if (net < 0) return { ok: false, error: 'negNet' }
  const cnssP = pctM(baseCnss, num(p, 'cnss_patronal'))
  const perteP = pctM(baseCnss, num(p, 'perte_emploi_patronal'))
  const at = pctM(baseCnss, num(p, 'accident_travail'))
  const tfp = bool(p, 'tfp_exoneree') ? 0 : pctM(brut, num(p, 'tfp'))
  const fop = pctM(brut, num(p, 'foprolos'))
  return {
    ok: true, heures_sup: fromM(hsM), brut: fromM(brut), base_cnss: fromM(baseCnss), cnss: fromM(cnss), perte_emploi_salarie: fromM(perte),
    cnss_salarie: fromM(cnss + perte), salaire_imposable: fromM(brut - deductible), irpp: fromM(irpp), css: fromM(css), net_a_payer: fromM(net),
    cnss_patronal_seul: fromM(cnssP), perte_emploi_patronal: fromM(perteP), cnss_patronal: fromM(cnssP + perteP), accident_travail: fromM(at),
    tfp: fromM(tfp), foprolos: fromM(fop), cout_total: fromM(brut + cnssP + perteP + at + tfp + fop),
  }
}

/** A case of the shared fixtures: contract base + regime → hourly rate and default majoration, then the slip. */
export type FixtureCase = {
  id: string; params: SlipParams; input: SlipInput & { base_contrat?: number }; regime?: string; taux_temps_partiel?: number
  regime_defaut?: string; chef_famille?: boolean; nb_enfants?: number; irpp_auto?: boolean; expected: Record<string, string | number | null>
}
export function computeCase(c: FixtureCase): SlipCalc & { taux_horaire?: number } {
  const regime = regimeOf(c.regime, c.regime_defaut)
  const th = tauxHoraire(c.input.base_contrat ?? c.input.salaire_base, c.params, regime, c.taux_temps_partiel ?? 100, c.regime_defaut)
  const maj = c.input.hs_majoration ?? majorationHs(c.params, regime)
  const out = computeSlip({ ...c.input, taux_horaire: th, hs_majoration: maj }, c.params, { chef_famille: !!c.chef_famille, nb_enfants: c.nb_enfants ?? 0 }, c.irpp_auto ?? true)
  return out
}
