import { calcSlip, irppMensuel } from './payrollMath'

const base = { salaire_base: 0, heures_sup: 0, primes: 0, indemnites: 0, absences: 0, irpp: 0, autres_retenues: 0, avances: 0 }

test('mirrors the backend: brut, CNSS employee, net, CNSS employer', () => {
  const r = calcSlip({ ...base, salaire_base: 1500, primes: 100, heures_sup: 50.5, absences: 20.25, irpp: 120, autres_retenues: 10, avances: 200 }, 9.18, 16.57)
  // brut = 1500 + 50.5 + 100 - 20.25 = 1630.25 ; cnss = 1630.25 * 9.18% = 149.65695 -> 149.657 ; patronal = 270.132425 -> 270.132
  expect(r).toEqual({ ok: true, brut: 1630.25, cnss_salarie: 149.657, irpp: 120, css: 0, net_a_payer: 1150.593, cnss_patronal: 270.132 })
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

const AUTO = { irpp_frais_pro_taux: 10, irpp_frais_pro_plafond: 2000, irpp_deduction_chef_famille: 300, irpp_deduction_enfant: 100, css_taux: 0.5, chef_famille: false, nb_enfants: 0 }
test('automatic IRPP from the annual scale, same as the server (1 500 TND gross, single)', () => {
  // base = 1500 - 137.7 = 1362.3 ; ×12 = 16347.6 ; − 10 % = 14712.84 ; IRPP = 750 + 4712.84 × 25 % = 1928.21 / 12 = 160.684
  // CSS = 14712.84 × 0.5 % / 12 = 6.130
  expect(irppMensuel(1500000, 137700, AUTO)).toEqual({ irpp: 160684, css: 6130 })
})
test('family deductions lower the IRPP; a low salary pays no IRPP nor CSS', () => {
  const single = irppMensuel(1500000, 137700, AUTO).irpp
  const family = irppMensuel(1500000, 137700, { ...AUTO, chef_famille: true, nb_enfants: 2 }).irpp
  expect(family).toBeLessThan(single)
  expect(irppMensuel(450000, 41310, AUTO)).toEqual({ irpp: 0, css: 0 })
})
test('the slip uses the automatic IRPP and CSS when given the scale', () => {
  const r = calcSlip({ ...base, salaire_base: 1500 }, 9.18, 16.57, AUTO)
  expect(r).toMatchObject({ ok: true, brut: 1500, cnss_salarie: 137.7, irpp: 160.684, css: 6.13, net_a_payer: 1195.486 })
})

test('a one-off bonus is taxed by annual regularisation, not x 12 (13th month)', () => {
  const auto = { irpp_frais_pro_taux: 10, irpp_frais_pro_plafond: 2000, irpp_deduction_chef_famille: 300, irpp_deduction_enfant: 100, css_taux: 0.5, chef_famille: true, nb_enfants: 2 }
  // base 2 500, bonus 2 500: regular monthly IRPP 389.483 + tax of the bonus on top of the year = 1 070.633
  const r = calcSlip({ salaire_base: 2500, heures_sup: 0, primes: 2500, indemnites: 0, absences: 0, irpp: 0, autres_retenues: 0, avances: 0 }, 9.18, 16.57, auto)
  expect(r.ok && r.irpp).toBe(1070.633)
})
