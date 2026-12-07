import { r3, type OpenInvoice } from './paymentsApi'

export type Amounts = Record<number, number | undefined>

export const allocBody = (invoices: OpenInvoice[], amounts: Amounts) =>
  invoices.filter((f) => (amounts[f.id] ?? 0) > 0).map((f) => ({ facture_id: f.id, montant_affecte: r3(amounts[f.id] as number) }))

export const allocTotal = (amounts: Amounts) => r3(Object.values(amounts).reduce<number>((s, v) => s + (v ?? 0), 0))
