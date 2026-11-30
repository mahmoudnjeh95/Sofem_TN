import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Client } from '../../lib/queries'
import { parseDecimal } from '../../lib/decimal'

/** Exact body accepted by POST/PUT /api/clients (ClientCreate / ClientUpdate). */
export type ClientPayload = {
  nom: string; contact: string | null; matricule_fiscal: string | null; adresse: string | null; ville: string | null
  pays: string; telephone: string | null; email: string | null; mode_reglement: string | null; notes: string | null
  plafond_credit: number | null; soumis_retenue: boolean; delai_paiement_jours: number | null
}

export type ClientForm = {
  nom: string; contact: string; matricule_fiscal: string; adresse: string; ville: string; pays: string; telephone: string
  email: string; mode_reglement: string; notes: string; plafond_credit: string; soumis_retenue: boolean; delai_paiement_jours: number | null
}

export const emptyForm = (): ClientForm => ({
  nom: '', contact: '', matricule_fiscal: '', adresse: '', ville: '', pays: 'Tunisie', telephone: '', email: '',
  mode_reglement: '', notes: '', plafond_credit: '', soumis_retenue: false, delai_paiement_jours: null,
})

export const formFromClient = (c: Client): ClientForm => ({
  nom: c.nom ?? '', contact: c.contact ?? '', matricule_fiscal: c.matricule_fiscal ?? '', adresse: c.adresse ?? '', ville: c.ville ?? '',
  pays: c.pays ?? 'Tunisie', telephone: c.telephone ?? '', email: c.email ?? '', mode_reglement: c.mode_reglement ?? '', notes: c.notes ?? '',
  plafond_credit: c.plafond_credit == null ? '' : String(c.plafond_credit), soumis_retenue: !!c.soumis_retenue,
  delai_paiement_jours: c.delai_paiement_jours ?? null,
})

const nul = (s: string) => (s.trim() === '' ? null : s.trim())

export function toPayload(f: ClientForm): ClientPayload {
  const limit = parseDecimal(f.plafond_credit) ?? null
  return {
    nom: f.nom.trim(), contact: nul(f.contact), matricule_fiscal: nul(f.matricule_fiscal), adresse: nul(f.adresse), ville: nul(f.ville),
    pays: f.pays.trim() || 'Tunisie', telephone: nul(f.telephone), email: nul(f.email), mode_reglement: nul(f.mode_reglement), notes: nul(f.notes),
    plafond_credit: limit !== null && Number.isFinite(limit) ? limit : null, soumis_retenue: f.soumis_retenue, delai_paiement_jours: f.delai_paiement_jours,
  }
}

export function useSaveClient() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, form }: { id?: number; form: ClientForm }) =>
      id ? api(`/api/clients/${id}`, { method: 'PUT', body: toPayload(form) }) : api('/api/clients', { method: 'POST', body: toPayload(form) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clients'] }),
  })
}

export function useDeactivateClient() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => api(`/api/clients/${id}`, { method: 'DELETE', body: { reason: reason.trim() || null } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clients'] }),
  })
}
