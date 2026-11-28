import { calcSlip } from './payrollMath'

const base = { salaire_base: 0, heures_sup: 0, primes: 0, indemnites: 0, absences: 0, irpp: 0, autres_retenues: 0, avances: 0 }

test('mirrors the backend: brut, CNSS employee, net, CNSS employer', () => {
  const r = calcSlip({ ...base, salaire_base: 1500, primes: 100, heures_sup: 50.5, absences: 20.25, irpp: 120, autres_retenues: 10, avances: 200 }, 9.18, 16.57)
  // brut = 1500 + 50.5 + 100 - 20.25 = 1630.25 ; cnss = 1630.25 * 9.18% = 149.65695 -> 149.657 ; patronal = 270.132425 -> 270.132
  expect(r).toEqual({ ok: true, brut: 1630.25, cnss_salarie: 149.657, net_a_payer: 1150.593, cnss_patronal: 270.132 })
})
test('rounds half up to the millime like r3()', () => {
  const r = calcSlip({ ...base, salaire_base: 0.005 }, 10, 10)
  expect(r).toMatchObject({ ok: true, brut: 0.005, cnss_salarie: 0.001, cnss_patronal: 0.001 })
})
test('negative brut and negative net are refused', () => {
  expect(calcSlip({ ...base, salaire_base: 100, absences: 150 }, 9.18, 16.57)).toEqual({ ok: false, error: 'negBrut' })
  expect(calcSlip({ ...base, salaire_base: 100, avances: 100 }, 9.18, 16.57)).toEqual({ ok: false, error: 'negNet' })
})
test('a net of exactly zero is accepted', () => {
  // brut 100, cnss 9.18% = 9.18, net 0 with 90.82 of deductions
  expect(calcSlip({ ...base, salaire_base: 100, avances: 90.82 }, 9.18, 16.57)).toMatchObject({ ok: true, net_a_payer: 0 })
})
