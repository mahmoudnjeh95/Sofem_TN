import { api } from '../../lib/api'

type Cmd = { client_id: number | null; bons_livraison: { id: number; numero: string; statut: string }[] }

/** Who may do both steps: write a delivery note (valider) AND open an invoice. */
export const canDeliverAndInvoice = (role: string) => ['ADMIN', 'MANAGER', 'FINANCE'].includes(role.toUpperCase())
/** Orders that can still have goods to deliver. */
export const isDeliverable = (statutGlobal: string) => ['CONFIRMEE', 'EN_PRODUCTION'].includes(statutGlobal)

export class DeliverInvoiceError extends Error {
  blId?: number
  blNumero?: string
  constructor(message: string, blId?: number, blNumero?: string) { super(message); this.blId = blId; this.blNumero = blNumero }
}

/**
 * "Livrer et facturer", using only the existing endpoints and never creating an invoice:
 *  1. reuse the order's single draft delivery note, or make one (POST /api/bl/from-commande/{id}: what is left to deliver);
 *  2. deliver it (POST /api/bl/{id}/valider, no credit-limit override: a refusal stops here, the BL stays a draft);
 *  3. return where to go: the invoice form with that delivery note ticked (the invoice is created when the user saves it,
 *     and the server refuses a delivery note already on an invoice, so nothing can be billed twice).
 */
export async function deliverThenInvoiceTarget(commandeId: number): Promise<string> {
  const c = await api<Cmd>(`/api/commandes-client/${commandeId}`)
  if (c.client_id == null) throw new DeliverInvoiceError('La commande n\'a pas de client enregistré')
  const drafts = c.bons_livraison.filter((b) => b.statut === 'DRAFT')
  if (drafts.length > 1) throw new DeliverInvoiceError(`Plusieurs BL brouillon (${drafts.map((b) => b.numero).join(', ')}) : ouvrez-les un par un`)
  let bl: { id: number; numero: string } | undefined = drafts[0]
  if (!bl) bl = await api<{ id: number; numero: string }>(`/api/bl/from-commande/${commandeId}`, { method: 'POST', body: {} })
  try {
    await api(`/api/bl/${bl.id}/valider`, { method: 'POST', body: {} })
  } catch (e) {
    throw new DeliverInvoiceError((e as Error).message, bl.id, bl.numero)
  }
  return `/sales/invoices/new?client=${c.client_id}&bl=${bl.id}`
}
