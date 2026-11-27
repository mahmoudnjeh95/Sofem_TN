import { contrastRatio } from './contrast'

test('black on white is 21:1', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
})
test('same color is 1:1', () => {
  expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5)
})
test('accepts 3-digit hex', () => {
  expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 1)
})
