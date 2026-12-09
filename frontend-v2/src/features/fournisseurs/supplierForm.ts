import { parseNumber } from '../../components/line-grid/gridLogic'
import type { Fournisseur } from '../../lib/queries'

export type F = { nom: string; contact: string; telephone: string; email: string; adresse: string; ville: string; matricule_fiscal: string; statut: string; mode_reglement: string; delai: number | null; tva: string; retenue: boolean; tauxRetenue: string; nature: string; notes: string }

export const empty = (): F => ({ nom: '', contact: '', telephone: '', email: '', adresse: '', ville: '', matricule_fiscal: '', statut: 'ACTIF', mode_reglement: '', delai: null, tva: '', retenue: false, tauxRetenue: '', nature: '', notes: '' })

export const fromSupplier = (s: Fournisseur): F => ({
  nom: s.nom, contact: s.contact ?? '', telephone: s.telephone ?? '', email: s.email ?? '', adresse: s.adresse ?? '', ville: s.ville ?? '', matricule_fiscal: s.matricule_fiscal ?? '',
  statut: s.statut ?? 'ACTIF', mode_reglement: s.mode_reglement ?? '', delai: s.delai_paiement_jours ?? null, tva: s.tva_defaut == null ? '' : String(s.tva_defaut),
  retenue: !!s.soumis_retenue, tauxRetenue: s.taux_retenue == null ? '' : String(s.taux_retenue), nature: s.nature_retenue ?? '', notes: s.notes ?? '',
})

/** Create sends only what was filled (server defaults do the rest); update sends everything, nulls where a default should apply. */
export function toCreateBody(f: F) {
  const body: Record<string, unknown> = { nom: f.nom.trim(), pays: 'Tunisie', statut: f.statut }
  for (const k of ['contact', 'telephone', 'email', 'adresse', 'ville', 'matricule_fiscal', 'mode_reglement', 'notes'] as const) if (f[k].trim()) body[k] = f[k].trim()
  if (f.delai != null) body.delai_paiement_jours = f.delai
  const tva = parseNumber(f.tva); if (tva !== undefined) body.tva_defaut = tva
  if (f.retenue) body.soumis_retenue = true
  const tr = parseNumber(f.tauxRetenue); if (tr !== undefined) body.taux_retenue = tr
  if (f.retenue && f.nature) body.nature_retenue = f.nature
  return body
}

export const toUpdateBody = (f: F) => ({
  nom: f.nom.trim(), contact: f.contact.trim(), telephone: f.telephone.trim(), email: f.email.trim(), adresse: f.adresse.trim(), ville: f.ville.trim(),
  matricule_fiscal: f.matricule_fiscal.trim(), statut: f.statut, mode_reglement: f.mode_reglement.trim(), notes: f.notes.trim(),
  delai_paiement_jours: f.delai, tva_defaut: parseNumber(f.tva) ?? null, soumis_retenue: f.retenue, taux_retenue: parseNumber(f.tauxRetenue) ?? null,
  nature_retenue: f.nature || null,
})

export const NATURES_RETENUE = ['ACHATS', 'HONORAIRES', 'LOYERS', 'NON_RESIDENT'] as const
