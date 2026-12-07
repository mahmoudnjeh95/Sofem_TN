import { isoToday } from '../../lib/dates'

export type OFRow = { id: number; numero: string; produit_nom?: string; produit_code?: string; quantite: number; priorite?: string; statut: string; client_nom?: string | null; date_echeance?: string | null; atelier?: string | null; chef_projet_nom?: string | null; operations?: { id: number; statut: string }[] }

export const isLate = (o: Pick<OFRow, 'date_echeance' | 'statut'>, today = isoToday()) => !!o.date_echeance && o.date_echeance.slice(0, 10) < today && o.statut !== 'COMPLETED' && o.statut !== 'CANCELLED'
