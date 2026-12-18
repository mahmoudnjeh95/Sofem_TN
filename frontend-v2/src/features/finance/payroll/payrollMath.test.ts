import fixtures from '../../../../../backend/tests/fixtures/payroll_cases.json'
import { computeCase, computeSlip, irppMensuel, type FixtureCase, type SlipParams } from './payrollMath'

// Shared with backend/tests/test_payroll_engine.py (spec D4): the preview and the server cannot diverge.
const CASES = (fixtures as unknown as { cases: FixtureCase[] }).cases
const KEYS = ['heures_sup', 'brut', 'base_cnss', 'cnss', 'perte_emploi_salarie', 'cnss_salarie', 'salaire_imposable', 'irpp', 'css', 'net_a_payer',
  'cnss_patronal_seul', 'perte_emploi_patronal', 'cnss_patronal', 'accident_travail', 'tfp', 'foprolos', 'cout_total'] as const

describe('payroll engine mirror on the shared fixtures', () => {
  test.each(CASES.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const r = computeCase(c)
    if ('error' in c.expected) {
      expect(r).toEqual({ ok: false, error: c.expected.error })
      return
    }
    expect(r.ok).toBe(true)
    const got = Object.fromEntries(KEYS.map((k) => [k, (r as unknown as Record<string, number>)[k].toFixed(3)]))
    const want = Object.fromEntries(KEYS.map((k) => [k, c.expected[k]]))
    expect(got).toEqual(want)
  })
})

const P26 = CASES.find((c) => c.id === 'T-P0.2-1')!.params
const base = { salaire_base: 0, heures_sup: 0, primes: 0, indemnites: 0, absences: 0, autres_retenues: 0, avances: 0 }
const single = { chef_famille: false, nb_enfants: 0 }

test('the spec example T-P0.2-1: CNSS + job-loss insurance, IRPP, CSS 0.5 %, net', () => {
  const c = CASES.find((x) => x.id === 'T-P0.2-1')!
  expect(computeCase(c)).toMatchObject({ ok: true, cnss_salarie: 157.416, irpp: 174.227, css: 6.401, net_a_payer: 1288.158, cout_total: 1944.45 })
})

test('an IRPP scale edited in the parameters is the one the preview uses', () => {
  const flat: SlipParams = { ...P26, bareme_irpp: [[5000, 0], [null, 20]] }
  const a = computeSlip({ ...base, salaire_base: 1500 }, P26, single)
  const b = computeSlip({ ...base, salaire_base: 1500 }, flat, single)
  expect(a.ok && b.ok).toBe(true)
  if (a.ok && b.ok) expect(b.irpp).not.toBe(a.irpp)
})

test('children are deducted only for the head of family (T-P0.3-1)', () => {
  const cnss = 193600
  const notChef = irppMensuel(2000000, cnss, P26, { chef_famille: false, nb_enfants: 3 })
  expect(notChef).toEqual({ irpp: 264100, css: 8199 })
  expect(irppMensuel(2000000, cnss, P26, { chef_famille: true, nb_enfants: 3 }).irpp).toBeLessThan(notChef.irpp)
})

test('a typed IRPP is kept; negative brut and net are refused', () => {
  expect(computeSlip({ ...base, salaire_base: 1500, irpp: 99, css: 1, irpp_manuel: true }, P26, single)).toMatchObject({ ok: true, irpp: 99, css: 1 })
  expect(computeSlip({ ...base, salaire_base: 100, absences: 150 }, P26, single)).toEqual({ ok: false, error: 'negBrut' })
  expect(computeSlip({ ...base, salaire_base: 100, avances: 100 }, P26, single)).toEqual({ ok: false, error: 'negNet' })
})

test('every rate comes from the parameters: x 1.1 changes the slip', () => {
  const scaled: SlipParams = Object.fromEntries(Object.entries(P26).map(([k, v]) =>
    [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? String(Number(v) * 1.1) : v]))
  const a = computeSlip({ ...base, salaire_base: 1500 }, P26, single)
  const b = computeSlip({ ...base, salaire_base: 1500 }, scaled, single)
  expect(a).not.toEqual(b)
})
