import { filterOptions, type Option } from './filterOptions'

const opts: Option[] = [
  { value: 1, label: 'Élevé', group: 'Priorité' },
  { value: 2, label: 'Bas', group: 'Priorité' },
  { value: 3, label: 'Tunis', group: 'Ville', hint: 'Capitale' },
  { value: 4, label: 'Sfax', group: 'Ville', keywords: ['gabes-route'] },
  { value: 5, label: 'Sans groupe' },
]

test('matches ignoring accents and case', () => {
  const r = filterOptions(opts, 'ELEVE')
  expect(r.flatMap((g) => g.items.map((i) => i.value))).toEqual([1])
})
test('matches on hint and keywords', () => {
  expect(filterOptions(opts, 'capitale')[0].items[0].value).toBe(3)
  expect(filterOptions(opts, 'gabes')[0].items[0].value).toBe(4)
})
test('groups keep first-appearance order; ungrouped has null group', () => {
  const r = filterOptions(opts, '')
  expect(r.map((g) => g.group)).toEqual(['Priorité', 'Ville', null])
})
test('recents come first on empty query and are not duplicated', () => {
  const r = filterOptions(opts, '', [4, 2])
  expect(r[0]).toEqual({ group: 'recent', items: [opts[3], opts[1]] })
  const all = r.flatMap((g) => g.items.map((i) => i.value))
  expect(all.filter((v) => v === 4).length).toBe(1)
})
test('recents ignored when a query is typed', () => {
  expect(filterOptions(opts, 'sfax', [4]).map((g) => g.group)).toEqual(['Ville'])
})
test('empty result for no match', () => {
  expect(filterOptions(opts, 'zzz')).toEqual([])
})
test('5000 options filter under 50ms', () => {
  const big: Option[] = Array.from({ length: 5000 }, (_, i) => ({ value: i, label: `Produit ${i} Élément`, group: `G${i % 20}` }))
  filterOptions(big, 'x')
  const t = performance.now()
  filterOptions(big, 'element 49')
  expect(performance.now() - t).toBeLessThan(50)
})
