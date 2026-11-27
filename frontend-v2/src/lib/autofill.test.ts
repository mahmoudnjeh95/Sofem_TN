import { applyAutofill, type AutoRule } from './autofill'

type F = { client?: string; terms?: string; tva?: number; due?: string; note?: string }
const ctx = { days: { '30j': 30 } as Record<string, number> }
const rules: AutoRule<F>[] = [
  { source: 'client', clears: ['terms', 'tva'], fills: (c) => (c === 'ACME' ? { terms: '30j', tva: 19 } : {}) },
  { source: 'terms', clears: ['due'], fills: (t, x) => ({ due: `J+${x.days[t as string]}` }) },
]

test('fills dependent fields when the source changes', () => {
  const { next, auto } = applyAutofill<F>({ client: 'ACME' }, new Set(), 'client', rules, ctx)
  expect(next.tva).toBe(19)
  expect([...auto].sort()).toEqual(['due', 'terms', 'tva'])
})
test('chained rules resolve in one pass', () => {
  const { next } = applyAutofill<F>({ client: 'ACME' }, new Set(), 'client', rules, ctx)
  expect(next.terms).toBe('30j')
  expect(next.due).toBe('J+30')
})
test('never overwrites a touched field', () => {
  const { next, auto } = applyAutofill<F>({ client: 'ACME', terms: 'custom' }, new Set<keyof F>(['terms']), 'client', rules, ctx)
  expect(next.terms).toBe('custom')
  expect(auto.has('terms')).toBe(false)
  expect(next.tva).toBe(19)
})
test('clearing the source clears only previously auto-filled fields', () => {
  const state: F = { client: undefined, terms: '30j', tva: 7, note: 'x' }
  const { next, auto } = applyAutofill<F>(state, new Set<keyof F>(['tva']), 'client', rules, ctx, new Set<keyof F>(['terms']))
  expect(next.terms).toBeUndefined()
  expect(next.tva).toBe(7)
  expect(next.note).toBe('x')
  expect(auto.has('terms')).toBe(false)
})
test('field without rules is a no-op', () => {
  const state: F = { note: 'a' }
  const { next, auto } = applyAutofill<F>(state, new Set(), 'note', rules, ctx)
  expect(next).toEqual(state)
  expect(auto.size).toBe(0)
})
test('does not mutate the input state', () => {
  const state: F = { client: 'ACME' }
  applyAutofill<F>(state, new Set(), 'client', rules, ctx)
  expect(state).toEqual({ client: 'ACME' })
})
