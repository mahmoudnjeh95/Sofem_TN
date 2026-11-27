import { matchOption, parseClipboard, parseNumber } from './gridLogic'

describe('parseClipboard', () => {
  test('splits Excel text into rows and cells', () => {
    expect(parseClipboard('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']])
  })
  test('a single value is a 1x1 matrix', () => {
    expect(parseClipboard('hello')).toEqual([['hello']])
  })
  test('unquotes Excel quoted cells and keeps embedded tabs/newlines out of the grid shape', () => {
    expect(parseClipboard('"x y"\t"say ""hi"""\n')).toEqual([['x y', 'say "hi"']])
  })
  test('keeps empty cells between tabs', () => {
    expect(parseClipboard('a\t\tc')).toEqual([['a', '', 'c']])
  })
  test('empty input gives no rows', () => {
    expect(parseClipboard('')).toEqual([])
  })
})

describe('parseNumber', () => {
  test.each([
    ['12', 12], ['12.5', 12.5], ['12,5', 12.5], ['1 234,50', 1234.5], ['1\u00a0234,50', 1234.5],
    ['1,234.50', 1234.5], ['1.234,50', 1234.5], ['-3', -3], ['  7 ', 7], ['19 %', 19], ['125,000 TND', 125],
  ])('%s -> %s', (input, out) => expect(parseNumber(input)).toBe(out))
  test.each(['', 'abc', '--', ','])('"%s" is not a number', (input) => expect(parseNumber(input)).toBeUndefined())
})

describe('matchOption', () => {
  const opts = [
    { value: 1, label: 'Axe transmission Ø120', hint: 'AX-120' },
    { value: 2, label: 'Axe transmission Ø160', hint: 'AX-160' },
    { value: 3, label: 'Plaque acier', keywords: ['PL-S355'] },
  ]
  test('matches by code (hint) or keyword, ignoring case and accents', () => {
    expect(matchOption(opts, 'ax-120')?.value).toBe(1)
    expect(matchOption(opts, 'pl-s355')?.value).toBe(3)
    expect(matchOption(opts, 'PLAQUE ACIER')?.value).toBe(3)
  })
  test('a unique partial label match is accepted, an ambiguous one is not', () => {
    expect(matchOption(opts, 'plaque')?.value).toBe(3)
    expect(matchOption(opts, 'axe transmission')).toBeUndefined()
  })
  test('unknown text matches nothing', () => {
    expect(matchOption(opts, 'zzz')).toBeUndefined()
    expect(matchOption(opts, '')).toBeUndefined()
  })
})
