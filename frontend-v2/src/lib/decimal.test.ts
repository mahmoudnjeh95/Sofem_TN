import { normalizeDecimalText, parseDecimal } from './decimal'

test('parseDecimal reads comma or dot decimals and spaced thousands', () => {
  expect(parseDecimal('1250,5')).toBe(1250.5)
  expect(parseDecimal('10 000,500')).toBe(10000.5)
  expect(parseDecimal('10 000.25')).toBe(10000.25)
  expect(parseDecimal('')).toBeUndefined()
  expect(parseDecimal('  ')).toBeUndefined()
  expect(Number.isNaN(parseDecimal('abc'))).toBe(true)
  expect(Number.isNaN(parseDecimal('1,2,3'))).toBe(true)
})
test('normalizeDecimalText turns what is typed into a dot decimal', () => {
  expect(normalizeDecimalText('1 250,5')).toBe('1250.5')
})
