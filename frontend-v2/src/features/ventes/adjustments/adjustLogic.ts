// Amounts computed exactly like backend/routes/creances_ext.py (Decimal, ROUND_HALF_UP to 3 decimals), in integer millimes.
const EPS = 0.0005

/** Withholding rates (%) offered when recording a customer withholding. The API accepts any number; these are the legal Tunisian rates (inferred, the default is the `retenue_source_taux` setting). */
export const RETENUE_RATES = [1, 1.5, 3, 5, 10, 15, 20, 25]

const toMillimes = (n: number) => Math.round((Number(n) || 0) * 1000)

/** r3(base * taux / 100) with base = TTC - timbre (the stamp is never withheld on). Round half up on exact integers. */
export function retenueAmount(ttc: number, timbre: number, taux: number): number {
  const baseM = toMillimes(ttc) - toMillimes(timbre)
  const tauxC = Math.round((Number(taux) || 0) * 100)
  if (baseM <= 0 || tauxC <= 0) return 0
  return Math.floor((baseM * tauxC * 2 + 10000) / 20000) / 1000
}
export const retenueBase = (ttc: number, timbre: number) => (toMillimes(ttc) - toMillimes(timbre)) / 1000

/** r3 of a user-typed amount. */
export const r3 = (n: number) => Math.round((Number(n) || 0) * 1000 + (n < 0 ? -1e-9 : 1e-9)) / 1000

/** Backend rule: 0 < montant <= reste (+ tolerance). */
export const amountOk = (montant: number, max: number) => montant > 0 && montant <= max + EPS

export const MIN_MOTIF = 3
export const motifOk = (s: string) => s.trim().length >= MIN_MOTIF
export const REMB_METHODS = ['VIREMENT', 'ESPECES', 'CHEQUE']
