import { applyAutofill, asTyped, reduceAuto, type AutoRule } from './autofill'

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

describe('reduceAuto', () => {
  const start = { values: {} as F, touched: new Set<keyof F>(), auto: new Set<keyof F>() }
  test('manual edit marks the field touched and not auto', () => {
    const s = reduceAuto(start, 'terms', 'custom', true, rules, ctx)
    expect(s.touched.has('terms')).toBe(true)
    expect(s.auto.has('terms')).toBe(false)
  })
  test('auto-filled values are flagged and survive later source clears only if touched', () => {
    let s = reduceAuto(start, 'client', 'ACME', true, rules, ctx)
    expect(s.auto.has('tva')).toBe(true)
    s = reduceAuto(s, 'client', undefined, true, rules, ctx)
    expect(s.values.tva).toBeUndefined()
    expect(s.auto.size).toBe(0)
  })
  test('manually emptying a field makes it eligible for auto-fill again', () => {
    let s = reduceAuto(start, 'terms', 'custom', true, rules, ctx)
    s = reduceAuto(s, 'terms', '', true, rules, ctx)
    expect(s.touched.has('terms')).toBe(false)
    s = reduceAuto(s, 'client', 'ACME', true, rules, ctx)
    expect(s.values.terms).toBe('30j')
  })
})

test('a saved value goes with its source, a value typed here stays', () => {
  type L = { p: number | null; prix?: number; nom?: string }
  const rules: AutoRule<L>[] = [{ source: 'p', clears: ['prix', 'nom'], fills: (id) => ({ prix: Number(id) * 100, nom: `n${id}` }) }]
  const saved = asTyped<L>({ p: 1, prix: 80, nom: 'ancien' })
  expect(reduceAuto(saved, 'p', 2, true, rules, null).values).toEqual({ p: 2, prix: 200, nom: 'n2' })
  expect(reduceAuto(saved, 'p', 1, true, rules, null).values.prix).toBe(80)
  // emptied first, then chosen again
  expect(reduceAuto(reduceAuto(saved, 'p', null, true, rules, null), 'p', 2, true, rules, null).values.prix).toBe(200)
  const typed = reduceAuto(saved, 'prix', 75, true, rules, null)
  expect(reduceAuto(typed, 'p', 2, true, rules, null).values).toEqual({ p: 2, prix: 75, nom: 'n2' })
  expect(reduceAuto(saved, 'p', 2, true, [{ ...rules[0], keepsSaved: true }], null).values.prix).toBe(80)
})
