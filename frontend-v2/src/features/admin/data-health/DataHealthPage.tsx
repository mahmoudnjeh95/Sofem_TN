import { BackupLine } from '../../pilotage/dashboard/BackupLine'
import { getSession } from '../../../lib/api'
import { useQuery } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { api } from '../../../lib/api'
import { Link } from 'react-router-dom'

type Row = { id: number; nom?: string | null; numero?: string | null; client_nom?: string | null; date_facture?: string | null }
type PayRow = Row & { statut: string; effet_numero?: string | null; effet_statut?: string | null }
type Block = { total: number; lignes: Row[] }
type DupGroup = { motif: 'MATRICULE' | 'NOM'; cle: string; ids: number[]; noms: (string | null)[] }
type Dups = { total: number; groupes: DupGroup[] }
export type DataHealth = {
  clients_doublons: Dups; fournisseurs_doublons: Dups
  clients_sans_mf: Block; fournisseurs_sans_mf: Block
  factures_sans_client: Block; factures_sans_lignes: Block
  operateurs_partis_compte_ouvert?: Block; operateurs_sans_taux?: Block
  factures_numero_provisoire?: Block; paiements_statut_incoherent?: { total: number; lignes: PayRow[] }
  echeances_deja_en_banque?: Block
  resume: { problemes: number; erreurs: string[] }
}

/** Read-only data-quality report for administrators: duplicates, missing tax ids, incomplete records. */
export function DataHealthPage() {
  const { t } = useT()
  const q = useQuery({ queryKey: ['data-health'], queryFn: () => api<DataHealth>('/api/admin/data-health') })
  const d = q.data
  if (q.error) return <QueryError error={q.error} onRetry={() => q.refetch()} />

  const status = (kind: string, v?: string | null) => (v ? t(`status.${kind}.${v}`, { defaultValue: v }) : '—')
  const link = (to: string | undefined, children: React.ReactNode) => (to ? <Link to={to} className="text-accent hover:underline">{children}</Link> : children)
  const block = (title: string, b: Block | undefined, to?: (id: number) => string, detail?: (r: Row) => string) => (
    <Section title={title} total={b?.total ?? 0} loading={q.isLoading}>
      <ul className="space-y-1 text-sm">
        {(b?.lignes ?? []).map((r) => (
          <li key={r.id} className="flex flex-wrap gap-x-3"><span className="num font-medium">{link(to?.(r.id), r.numero ?? `#${r.id}`)}</span><span>{r.nom ?? r.client_nom ?? ''}</span><span className="text-muted">{detail ? detail(r) : r.date_facture ?? ''}</span></li>
        ))}
      </ul>
      {(b?.total ?? 0) > (b?.lignes.length ?? 0) && <p className="mt-2 text-xs text-muted">{t('dh.truncated', { defaultValue: 'Liste tronquée : {{n}} au total.', n: b?.total })}</p>}
    </Section>
  )
  const dups = (title: string, b: Dups | undefined, to: (id: number) => string) => (
    <Section title={title} total={b?.total ?? 0} loading={q.isLoading}>
      <ul className="space-y-1 text-sm">
        {(b?.groupes ?? []).map((g) => (
          <li key={`${g.motif}-${g.cle}`}>
            <span className="me-2 rounded bg-surface-3 px-1.5 py-0.5 text-xs">{g.motif === 'MATRICULE' ? t('dh.byMf', { defaultValue: 'Même matricule' }) : t('dh.byName', { defaultValue: 'Même nom' })}</span>
            {g.noms.map((n, i) => <span key={g.ids[i]}>{i > 0 && ' · '}{link(to(g.ids[i]), `${n ?? '—'} (#${g.ids[i]})`)}</span>)}
          </li>
        ))}
      </ul>
    </Section>
  )

  return (
    <div className="space-y-4">
      <PageHeader title={t('dh.title', { defaultValue: 'Qualité des données' })} subtitle={t('dh.subtitle', { defaultValue: 'Lecture seule : rien n’est modifié ici.' })} />
      {getSession()?.role === 'ADMIN' && <BackupLine />}
      {d && (
        <p role="status" className={`rounded-md px-3 py-2 ${d.resume.problemes ? 'bg-danger-bg text-danger' : 'bg-success-bg text-success'}`}>
          {d.resume.problemes ? t('dh.found', { defaultValue: 'Points à vérifier : {{n}}', n: d.resume.problemes }) : t('dh.clean', { defaultValue: 'Aucun problème détecté' })}
        </p>
      )}
      {d && d.resume.erreurs.length > 0 && <p role="alert" className="rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">{t('dh.skipped', { defaultValue: 'Contrôles non exécutés : {{list}}', list: d.resume.erreurs.join(', ') })}</p>}
      {dups(t('dh.clientDups', { defaultValue: 'Clients en double' }), d?.clients_doublons, (id) => `/sales/customers/${id}`)}
      {dups(t('dh.supplierDups', { defaultValue: 'Fournisseurs en double' }), d?.fournisseurs_doublons, () => '/purchasing/suppliers')}
      {block(t('dh.clientNoMf', { defaultValue: 'Clients sans matricule fiscal' }), d?.clients_sans_mf, (id) => `/sales/customers/${id}`)}
      {block(t('dh.supplierNoMf', { defaultValue: 'Fournisseurs sans matricule fiscal' }), d?.fournisseurs_sans_mf, () => '/purchasing/suppliers')}
      {block(t('dh.invNoClient', { defaultValue: 'Factures émises sans client' }), d?.factures_sans_client, (id) => `/sales/invoices/${id}`)}
      {block(t('dh.invNoLines', { defaultValue: 'Factures émises sans lignes' }), d?.factures_sans_lignes, (id) => `/sales/invoices/${id}`)}
      {block(t('dh.leftOpenLogin'), d?.operateurs_partis_compte_ouvert, () => '/admin/users')}
      {block(t('dh.noHourlyRate'), d?.operateurs_sans_taux, () => '/people/operators')}
      {block(t('dh.invTempNumber', { defaultValue: 'Factures émises sans numéro définitif' }), d?.factures_numero_provisoire, (id) => `/sales/invoices/${id}`)}
      {block(t('dh.earlyInstalment'), d?.echeances_deja_en_banque, () => '/sales/payment-plans')}
      {block(t('dh.payMismatch', { defaultValue: 'Règlements en désaccord avec leur chèque ou traite' }), d?.paiements_statut_incoherent, () => '/sales/payments', (r) => {
        const p = r as PayRow
        return t('dh.payMismatchRow', { defaultValue: 'Règlement : {{pay}} · {{num}} : {{state}}', pay: status('venc', p.statut), num: p.effet_numero ?? '—', state: status('trs', p.effet_statut) })
      })}
    </div>
  )
}

function Section({ title, total, loading, children }: { title: string; total: number; loading: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface-2 p-4">
      <h2 className="mb-2 font-semibold">{title} <span className="num text-muted">({loading ? '…' : total})</span></h2>
      {!loading && total === 0 ? <p className="text-sm text-success">✓</p> : children}
    </section>
  )
}
