// Mirrors backend/password_policy.py so the form can show what is missing before submitting.
// The server stays the rule: it re-checks everything.

export const PASSWORD_MIN = 8
const COMMON = new Set(['password', 'motdepasse', 'azerty', 'qwerty', 'admin', 'administrator', 'sofem', 'welcome', 'bienvenue', 'letmein', 'changeme'])

export type PasswordRule = 'length' | 'lower' | 'upper' | 'digit' | 'symbol' | 'username' | 'common'

export function passwordChecks(pw: string, username = ''): Record<PasswordRule, boolean> {
  const low = pw.toLowerCase()
  const u = username.trim().toLowerCase()
  return {
    length: pw.length >= PASSWORD_MIN && pw.length <= 128,
    lower: /[a-z]/.test(pw),
    upper: /[A-Z]/.test(pw),
    digit: /\d/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
    username: !(u.length >= 3 && low.includes(u)),
    common: !COMMON.has(low.replace(/[^a-z]/g, '')),
  }
}

export const passwordOk = (pw: string, username = '') => Object.values(passwordChecks(pw, username)).every(Boolean)

/** 0–4, for the strength meter. */
export function passwordScore(pw: string, username = ''): number {
  if (!pw) return 0
  const c = passwordChecks(pw, username)
  const classes = [c.lower, c.upper, c.digit, c.symbol].filter(Boolean).length
  let s = classes >= 3 ? 2 : classes >= 2 ? 1 : 0
  if (pw.length >= 12) s++
  if (pw.length >= 16 && classes === 4) s++
  if (!passwordOk(pw, username)) s = Math.min(s, 1)
  return Math.min(4, s)
}

/** Strong random temporary password (crypto RNG): 3 groups + digits + symbol. */
export function generatePassword(): string {
  const pick = (set: string, n: number) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => set[x % set.length]).join('')
  const up = 'ABCDEFGHJKLMNPQRSTUVWXYZ', low = 'abcdefghijkmnpqrstuvwxyz', dig = '23456789', sym = '@#!?%+='
  return `${pick(up, 1)}${pick(low, 4)}-${pick(up, 1)}${pick(low, 3)}${pick(sym, 1)}${pick(dig, 4)}`
}
