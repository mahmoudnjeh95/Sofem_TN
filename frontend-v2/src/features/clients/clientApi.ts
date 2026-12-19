import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { useOptimisticMutation, type Client } from '../../lib/queries'
import { parseDecimal } from '../../lib/decimal'

/** Exact body accepted by POST/PUT /api/clients (ClientCreate / ClientUpdate). */
export type ClientPayload = {
  nom: string; contact: string | null; matricule_fiscal: string | null; adresse: string | null; ville: string | null
  pays: string; telephone: string | null; email: string | null; mode_reglement: string | null; notes: string | null
  plafond_credit: number | null; soumis_retenue: boolean; delai_paiement_jours: number | null
  regime_tva: string; attestation_numero: string | null; attestation_date_fin: string | null
  taux_retenue: number | null; retenue_tva: boolean; compte_comptable: string | null
  tva_defaut: number | null
  modele_facture_id: number | null
}

export const REGIMES_TVA = ['ASSUJETTI', 'NON_ASSUJETTI', 'EXONERE', 'SUSPENSION', 'EXPORT'] as const

export type ClientForm = {
  nom: string; contact: string; matricule_fiscal: string; adresse: string; ville: string; pays: string; telephone: string
  email: string; mode_reglement: string; notes: string; plafond_credit: string; soumis_retenue: boolean; delai_paiement_jours: number | null
  regime_tva: string; attestation_numero: string; attestation_date_fin: string; taux_retenue: string; retenue_tva: boolean; compte_comptable: string
  tva_defaut: string
  modele_facture_id: number | null
}

export const emptyForm = (): ClientForm => ({
  nom: '', contact: '', matricule_fiscal: '', adresse: '', ville: '', pays: 'Tunisie', telephone: '', email: '',
  mode_reglement: '', notes: '', plafond_credit: '', soumis_retenue: false, delai_paiement_jours: null,
  regime_tva: 'ASSUJETTI', attestation_numero: '', attestation_date_fin: '', taux_retenue: '', retenue_tva: false, compte_comptable: '',
  tva_defaut: '', modele_facture_id: null,
})

export const formFromClient = (c: Client): ClientForm => ({
  nom: c.nom ?? '', contact: c.contact ?? '', matricule_fiscal: c.matricule_fiscal ?? '', adresse: c.adresse ?? '', ville: c.ville ?? '',
  pays: c.pays ?? 'Tunisie', telephone: c.telephone ?? '', email: c.email ?? '', mode_reglement: c.mode_reglement ?? '', notes: c.notes ?? '',
  plafond_credit: c.plafond_credit == null ? '' : String(c.plafond_credit), soumis_retenue: !!c.soumis_retenue,
  delai_paiement_jours: c.delai_paiement_jours ?? null,
  regime_tva: c.regime_tva ?? 'ASSUJETTI', attestation_numero: c.attestation_numero ?? '', attestation_date_fin: (c.attestation_date_fin ?? '').slice(0, 10),
  taux_retenue: c.taux_retenue == null ? '' : String(c.taux_retenue), retenue_tva: !!c.retenue_tva, compte_comptable: c.compte_comptable ?? '',
  tva_defaut: c.tva_defaut == null ? '' : String(c.tva_defaut), modele_facture_id: c.modele_facture_id ?? null,
})

const nul = (s: string) => (s.trim() === '' ? null : s.trim())

export function toPayload(f: ClientForm): ClientPayload {
  const limit = parseDecimal(f.plafond_credit) ?? null
  const ras = parseDecimal(f.taux_retenue) ?? null
  const tva = parseDecimal(f.tva_defaut) ?? null
  return {
    nom: f.nom.trim(), contact: nul(f.contact), matricule_fiscal: nul(f.matricule_fiscal), adresse: nul(f.adresse), ville: nul(f.ville),
    pays: f.pays.trim() || 'Tunisie', telephone: nul(f.telephone), email: nul(f.email), mode_reglement: nul(f.mode_reglement), notes: nul(f.notes),
    plafond_credit: limit !== null && Number.isFinite(limit) ? limit : null, soumis_retenue: f.soumis_retenue, delai_paiement_jours: f.delai_paiement_jours,
    regime_tva: f.regime_tva || 'ASSUJETTI', attestation_numero: nul(f.attestation_numero), attestation_date_fin: nul(f.attestation_date_fin),
    taux_retenue: ras !== null && Number.isFinite(ras) ? ras : null, retenue_tva: f.retenue_tva, compte_comptable: nul(f.compte_comptable),
    tva_defaut: tva !== null && Number.isFinite(tva) && !['EXONERE', 'SUSPENSION', 'EXPORT'].includes(f.regime_tva) ? tva : null,
    modele_facture_id: f.modele_facture_id,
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

/** Optimistic: the customer is flagged inactive in every cached list at once (rolled back on error, re-fetched after). */
export function useDeactivateClient() {
  return useOptimisticMutation<{ id: number; reason: string }>({
    mutationFn: ({ id, reason }) => api(`/api/clients/${id}`, { method: 'DELETE', body: { reason: reason.trim() || null } }),
    targets: [{ queryKey: ['clients'], apply: (cur, { id }) => (Array.isArray(cur) ? (cur as { id: number }[]).map((c) => (c.id === id ? { ...c, actif: false } : c)) : cur) }],
  })
}

/**
 * Full record of one customer (GET /api/clients/{id}): the list no longer carries the notes / custom parameters.
 * The list row (given, or found in the cached lists) is shown as placeholder until the detail arrives;
 * `isPlaceholderData` tells the editing form to wait for the real record.
 */
export function useClient(id: number | null | undefined, row?: Client | null) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['clients', 'detail', id],
    queryFn: () => api<Client>(`/api/clients/${id}`),
    enabled: id != null && Number.isFinite(id),
    placeholderData: () => row ?? [false, true].flatMap((v) => qc.getQueryData<Client[]>(['clients', v]) ?? []).find((c) => c.id === id),
  })
}
