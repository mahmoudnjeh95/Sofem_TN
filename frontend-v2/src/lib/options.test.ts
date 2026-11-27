import { optionsFrom } from './options'

test('merges defaults and existing values, de-duplicated ignoring case and accents', () => {
  const o = optionsFrom(['virement', 'cheque', ''], ['Chèque', 'Espèces', 'Virement'])
  expect(o.map((x) => x.label)).toEqual(['Chèque', 'Espèces', 'Virement'])
})
test('drops empty and null values; with no defaults the first spelling seen wins', () => {
  expect(optionsFrom([null, undefined, '  ', 'sfax', 'Sfax']).map((x) => x.label)).toEqual(['sfax'])
})
