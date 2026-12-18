import { isDue, preventiveDueIn } from './maintenanceDue'
import { daysLate } from './ofRow'

const o = (p: object) => ({ type_maintenance: 'PREVENTIVE', statut: 'PLANIFIE', date_planifiee: '2026-12-20', ...p })
test('preventive orders are due relative to today', () => {
  expect(preventiveDueIn(o({}), '2026-12-18')).toBe(2)
  expect(preventiveDueIn(o({ date_planifiee: '2026-12-10' }), '2026-12-18')).toBe(-8)
  expect(isDue(preventiveDueIn(o({ date_planifiee: '2026-12-30' }), '2026-12-18'))).toBe(false)
  expect(isDue(2)).toBe(true)
})
test('other types, closed orders and undated orders are ignored', () => {
  expect(preventiveDueIn(o({ type_maintenance: 'CORRECTIVE' }), '2026-12-18')).toBeNull()
  expect(preventiveDueIn(o({ statut: 'TERMINE' }), '2026-12-18')).toBeNull()
  expect(preventiveDueIn(o({ date_planifiee: null }), '2026-12-18')).toBeNull()
})
test('days late', () => {
  expect(daysLate({ date_echeance: '2026-12-15', statut: 'IN_PROGRESS' }, '2026-12-18')).toBe(3)
  expect(daysLate({ date_echeance: '2026-12-15', statut: 'COMPLETED' }, '2026-12-18')).toBe(0)
})

import { hoursLeft, isHoursDue } from './maintenanceDue'
test('hour-based plan: hours left before service', () => {
  expect(hoursLeft({ compteur_heures: 1180, intervalle_heures: 200, dernier_entretien_heures: 1000 })).toBe(20)
  expect(hoursLeft({ compteur_heures: '1250', intervalle_heures: '200', dernier_entretien_heures: '1000' })).toBe(-50)
  expect(hoursLeft({ compteur_heures: 100, intervalle_heures: null })).toBeNull()
  expect(isHoursDue(20)).toBe(true)
  expect(isHoursDue(500)).toBe(false)
  expect(isHoursDue(null)).toBe(false)
})
