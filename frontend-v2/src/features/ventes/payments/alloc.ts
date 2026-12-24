import { r3, type OpenInvoice } from './paymentsApi'

export type Amounts = Record<number, number | undefined>

export const allocBody = (invoices: OpenInvoice[], amounts: Amounts) =>
  invoices.filter((f) => (amounts[f.id] ?? 0) > 0).map((f) => ({ facture_id: f.id, montant_affecte: r3(amounts[f.id] as number) }))

/** Spread an amount over the open invoices: the ones named first, then the oldest due (the server's order). What a pending cheque covers is left alone. */
export function spread(invoices: OpenInvoice[], amount: number, first: number[] = []): Amounts {
  const out: Amounts = {}
  let left = r3(amount)
  for (const f of [...invoices.filter((x) => first.includes(x.id)), ...invoices.filter((x) => !first.includes(x.id))]) {
    const part = r3(Math.min(left, Number(f.reste) - Number(f.en_attente ?? 0)))
    if (part > 0) { out[f.id] = part; left = r3(left - part) }
  }
  return out
}

export const allocTotal = (amounts: Amounts) => r3(Object.values(amounts).reduce<number>((s, v) => s + (v ?? 0), 0))
