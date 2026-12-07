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

type RetLite = { statut: string; montant: number; date_certificat?: string | null }
export type CertMonth = { mois: number; nb: number; montant: number }

/** Years for which certificates were received (most recent first). */
export function certYears(rows: RetLite[]): number[] {
  const ys = new Set<number>()
  for (const r of rows) if (r.statut === 'RECU' && r.date_certificat) ys.add(Number(r.date_certificat.slice(0, 4)))
  return [...ys].filter((y) => y > 0).sort((a, b) => b - a)
}

/** Certificates received in `year`, by month of the certificate date: what SOFEM imputes on its own tax return.
 *  Summed in millimes so the total matches the rows to the millime. */
export function certificatsParMois(rows: RetLite[], year: number): { mois: CertMonth[]; nb: number; montant: number } {
  const acc = Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, nb: 0, m: 0 }))
  for (const r of rows) {
    if (r.statut !== 'RECU' || !r.date_certificat || Number(r.date_certificat.slice(0, 4)) !== year) continue
    const k = Number(r.date_certificat.slice(5, 7)) - 1
    if (k < 0 || k > 11) continue
    acc[k].nb += 1; acc[k].m += toMillimes(r.montant)
  }
  const mois = acc.filter((a) => a.nb > 0).map((a) => ({ mois: a.mois, nb: a.nb, montant: a.m / 1000 }))
  return { mois, nb: mois.reduce((s, a) => s + a.nb, 0), montant: acc.reduce((s, a) => s + a.m, 0) / 1000 }
}

/** Certificates still expected (withholding recorded, certificate not received). */
export function certificatsAttendus(rows: RetLite[]): { nb: number; montant: number } {
  const w = rows.filter((r) => r.statut === 'ATTENDU')
  return { nb: w.length, montant: w.reduce((s, r) => s + toMillimes(r.montant), 0) / 1000 }
}
