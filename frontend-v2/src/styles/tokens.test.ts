import { contrastRatio } from '../lib/contrast'
import { tokens, TEXT_PAIRS } from './tokens'

for (const theme of ['dark', 'light'] as const) {
  describe(`${theme} theme contrast`, () => {
    for (const [fg, bg, min] of TEXT_PAIRS) {
      test(`${fg} on ${bg} >= ${min}`, () => {
        const r = contrastRatio(tokens[theme][fg], tokens[theme][bg])
        expect(r, `${fg} ${tokens[theme][fg]} on ${bg} ${tokens[theme][bg]} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(min)
      })
    }
  })
}
test('both themes define the same tokens', () => {
  expect(Object.keys(tokens.dark).sort()).toEqual(Object.keys(tokens.light).sort())
})
