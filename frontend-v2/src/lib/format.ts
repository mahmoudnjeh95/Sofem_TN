export function money(n: number, currency = 'TND', lang = 'fr'): string {
  const digits = currency === 'TND' ? 3 : 2
  return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'fr-FR', {
    style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n)
}
