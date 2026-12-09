/** Same rule as the server: a Tunisian customer's tax id looks like 1234567A/A/M/000 (empty is allowed). */
export function mfOk(mf: string, pays: string): boolean {
  const v = mf.replace(/\s+/g, '').toUpperCase()
  if (!v) return true
  if (!['tunisie', 'tunisia', 'tn', ''].includes(pays.trim().toLowerCase())) return true
  return /^\d{6,9}[A-Z](?:\/[ABPDN]\/[MPCNE]\/\d{3})?$/.test(v)
}
