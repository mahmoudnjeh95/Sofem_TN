import { batchSkip, reminderLetter, nextAction } from './receivablesLogic'
import { allocate } from './receivablesLogic'

const rows = [
  { id: 1, reste: 100 },
  { id: 2, reste: 50 },
  { id: 3, reste: 200 },
]

test('pays the oldest invoices first, each up to its balance', () => {
  const r = allocate(180, rows)
  expect(r.amounts).toEqual({ 1: 100, 2: 50, 3: 30 })
  expect(r.advance).toBe(0)
})
test('a smaller amount only partly pays the first invoice', () => {
  expect(allocate(40, rows).amounts).toEqual({ 1: 40, 2: 0, 3: 0 })
})
test('what exceeds every balance becomes an advance', () => {
  const r = allocate(400, rows)
  expect(r.amounts).toEqual({ 1: 100, 2: 50, 3: 200 })
  expect(r.advance).toBe(50)
})
test('manually fixed rows keep their amount and are not auto-filled', () => {
  const r = allocate(180, rows, { 2: 10 })
  expect(r.amounts).toEqual({ 1: 100, 2: 10, 3: 70 })
  expect(r.advance).toBe(0)
})
test('locked amounts above the payment leave nothing for the others', () => {
  const r = allocate(50, rows, { 3: 80 })
  expect(r.amounts).toEqual({ 1: 0, 2: 0, 3: 80 })
  expect(r.advance).toBe(0)
  expect(r.over).toBe(30)
})
test('zero, negative or invalid payments allocate nothing', () => {
  for (const m of [0, -5, NaN]) expect(allocate(m, rows).amounts).toEqual({ 1: 0, 2: 0, 3: 0 })
})
test('works in 3-decimal money without drift', () => {
  const r = allocate(0.3, [{ id: 1, reste: 0.1 }, { id: 2, reste: 0.2 }, { id: 3, reste: 5 }])
  expect(r.amounts).toEqual({ 1: 0.1, 2: 0.2, 3: 0 })
})

import { promiseState } from './receivablesLogic'
test('a promise is upcoming until its day has passed, then broken', () => {
  expect(promiseState(null, '2026-12-18')).toBe('none')
  expect(promiseState('2026-12-18', '2026-12-18')).toBe('upcoming')
  expect(promiseState('2026-12-17', '2026-12-18')).toBe('broken')
})

test('a batch reminder leaves out the not-late, the formal notices, today’s and promised ones', () => {
  const d = '2026-12-22'
  expect(batchSkip({ niveau_relance: 0 }, d)).toBe('notLate')
  expect(batchSkip({ niveau_relance: 4 }, d)).toBe('formal')
  expect(batchSkip({ niveau_relance: 2, derniere_relance_date: `${d}T09:00:00` }, d)).toBe('today')
  expect(batchSkip({ niveau_relance: 2, promesse_date: '2026-12-30' }, d)).toBe('promise')
  expect(batchSkip({ niveau_relance: 2, promesse_date: '2026-12-01' }, d)).toBeNull()
})
test('the letter claims only overdue amounts not already covered by a cheque', () => {
  const r = reminderLetter((k) => k, 1, [
    { numero: 'A', reste: 100, en_attente: 40, jours_retard: 5 },
    { numero: 'B', reste: 50, en_attente: 50, jours_retard: 5 },
    { numero: 'C', reste: 70, jours_retard: 0 },
  ], String)
  expect(r.due).toBe(60)
  expect(r.text).toContain('- A : 60')
  expect(r.text).not.toMatch(/- [BC] /)
})

test('what to do today about a late customer', () => {
  const row = (x: object) => nextAction({ niveau_relance: 2, ...x }, '2026-12-24')
  expect(nextAction({ niveau_relance: 0 }, '2026-12-24')).toBeNull()
  expect(row({})).toBe('remind')
  expect(row({ promesse_date: '2026-12-28' })).toBeNull()                                                       // wait for the promise
  expect(row({ promesse_date: '2026-12-20', derniere_relance_date: '2026-12-10', derniere_relance_niveau: 2 })).toBe('promise')
  expect(row({ promesse_date: '2026-12-20', derniere_relance_date: '2026-12-22', derniere_relance_niveau: 2 })).toBeNull()  // already chased
  expect(row({ derniere_relance_date: '2026-12-20', derniere_relance_niveau: 2 })).toBeNull()
  expect(row({ derniere_relance_date: '2026-12-20', derniere_relance_niveau: 1 })).toBe('remind')
  expect(row({ derniere_relance_date: '2026-12-14', derniere_relance_niveau: 2 })).toBe('remind')
})
