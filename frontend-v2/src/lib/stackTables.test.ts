import { labelStackTables } from './stackTables'

test('each cell of a stack-phone table gets its column name (colspan cells get none)', () => {
  document.body.innerHTML = `
    <table class="stack-phone"><thead><tr><th>Désignation</th><th>Qté</th><th>Total HT</th></tr></thead>
      <tbody><tr><td>Cuve</td><td>2</td><td>10</td></tr><tr><td colspan="2">Sous-total</td><td>10</td></tr></tbody></table>
    <table><thead><tr><th>A</th></tr></thead><tbody><tr><td>x</td></tr></tbody></table>`
  labelStackTables()
  const [first, other] = document.querySelectorAll('table')
  const cells = [...first.querySelectorAll('td')].map((td) => td.getAttribute('data-label'))
  expect(cells).toEqual(['Désignation', 'Qté', 'Total HT', null, 'Total HT'])
  expect(other.querySelector('td')!.hasAttribute('data-label')).toBe(false)
})
