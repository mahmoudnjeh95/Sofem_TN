import { applyFacets, searchRows, sortRows, toCsv, type Col } from './tableLogic'

type R = { id: number; name: string; amount: number | null; city: string }
const rows: R[] = [
  { id: 1, name: 'Élan', amount: 10, city: 'Tunis' },
  { id: 2, name: 'Zèbre', amount: null, city: 'Sfax' },
  { id: 3, name: 'alpha', amount: 2, city: 'Tunis' },
]
const cols: Col<R>[] = [
  { id: 'name', header: 'Nom', accessor: (r) => r.name },
  { id: 'amount', header: 'Montant', accessor: (r) => r.amount, numeric: true },
  { id: 'city', header: 'Ville', accessor: (r) => r.city },
]

describe('sortRows', () => {
  test('sorts text accent- and case-insensitively', () => {
    expect(sortRows(rows, cols[0], 'asc').map((r) => r.id)).toEqual([3, 1, 2])
  })
  test('sorts numbers numerically, nulls always last', () => {
    expect(sortRows(rows, cols[1], 'asc').map((r) => r.id)).toEqual([3, 1, 2])
    expect(sortRows(rows, cols[1], 'desc').map((r) => r.id)).toEqual([1, 3, 2])
  })
  test('does not mutate input', () => {
    const copy = [...rows]
    sortRows(rows, cols[0], 'desc')
    expect(rows).toEqual(copy)
  })
})
test('searchRows matches any column ignoring accents', () => {
  expect(searchRows(rows, cols, 'elan').map((r) => r.id)).toEqual([1])
  expect(searchRows(rows, cols, 'sfax').map((r) => r.id)).toEqual([2])
  expect(searchRows(rows, cols, '  ').length).toBe(3)
})
test('applyFacets keeps rows matching every selected facet', () => {
  const f = [{ id: 'city', accessor: (r: R) => r.city }]
  expect(applyFacets(rows, f, { city: 'Tunis' }).map((r) => r.id)).toEqual([1, 3])
  expect(applyFacets(rows, f, { city: null }).length).toBe(3)
})
describe('toCsv', () => {
  test('uses semicolons, quotes special values and starts with a BOM for Excel', () => {
    const csv = toCsv([{ ...rows[0], name: 'A;"B"\nC' }], cols)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('Nom;Montant;Ville')
    expect(csv).toContain('"A;""B""\nC";10;Tunis')
  })
  test('renders null as empty', () => {
    expect(toCsv([rows[1]], cols)).toContain('Zèbre;;Sfax')
  })
  test('neutralises spreadsheet formulas', () => {
    expect(toCsv([{ ...rows[0], name: '=SUM(A1)' }], cols)).toContain("'=SUM(A1)")
  })
  test.each([['tab', '\t=1+1'], ['carriage return', '\r=1+1'], ['leading space', '  =HYPERLINK("x")'], ['plus', '+1'], ['at', '@SUM(1)'], ['minus', '-2+3']])(
    'neutralises formulas hidden behind %s',
    (_n, evil) => {
      const csv = toCsv([{ ...rows[0], name: evil }], cols)
      const first = csv.slice(csv.indexOf('\r\n', 1) + 2) // body line (header has no CR inside)
      // the first field must start with an apostrophe (inside quotes when it holds special characters)
      expect(first.replace(/^"/, '')).toMatch(/^'/)
    },
  )
  test('keeps real numbers untouched', () => {
    expect(toCsv([{ ...rows[0], amount: -5 }], cols)).toContain(';-5;')
  })
})

describe('toCsv for French Excel', () => {
  const c2: Col<R>[] = [{ id: 'amount', header: '+90 j', accessor: (r) => r.amount }, { id: 'city', header: 'Statut', accessor: (r) => r.city }]
  test('numbers use a decimal comma and our headers are not defused', () => {
    const csv = toCsv([{ ...rows[0], amount: 2968.652 }], c2)
    expect(csv).toContain('+90 j;Statut')
    expect(csv).toContain('2968,652;Tunis')
  })
  test('a column with a format exports the label, not the code', () => {
    expect(toCsv([rows[1]], c2, { city: (v) => `Ville ${v}` })).toContain(';Ville Sfax')
  })
})
