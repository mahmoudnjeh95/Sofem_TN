import { passwordChecks, passwordOk, passwordScore } from './password'

test('the rules match the server', () => {
  expect(passwordOk('Forge@3026', 'jdoe')).toBe(true)
  expect(passwordOk('Forge@3026jdoe', 'jdoe')).toBe(false) // contains the username
  expect(passwordOk('Admin@3026', 'x')).toBe(false) // only a common word plus digits
  expect(passwordChecks('short1!', '').length).toBe(false)
  expect(passwordChecks('nouppercase1!', '').upper).toBe(false)
  expect(passwordChecks('NOLOWER1!', '').lower).toBe(false)
  expect(passwordChecks('NoDigits!!', '').digit).toBe(false)
  expect(passwordChecks('NoSymbol123', '').symbol).toBe(false)
  expect(passwordChecks('Password1!', '').common).toBe(false)
})
test('score grows with length and variety, and stays low while a rule fails', () => {
  expect(passwordScore('')).toBe(0)
  expect(passwordScore('abcdefgh')).toBeLessThanOrEqual(1)
  expect(passwordScore('Fer-Forge#2026')).toBeGreaterThanOrEqual(3)
  expect(passwordScore('Very-Long-Steel#Gear-2026')).toBe(4)
})
