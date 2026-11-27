export function money(n: number, currency = 'TND', lang = 'fr', digitsOverride?: number): string {
  const digits = digitsOverride ?? (currency === 'TND' ? 3 : 2)
  return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'fr-FR', {
    style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n)
}
