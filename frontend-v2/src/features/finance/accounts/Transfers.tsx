import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { fmtDay, refreshAccounts, tnd, virementType, useRefresh, type Compte, type Virement } from './api'
import { MotifForm } from './MotifForm'
import { DateInput } from '../../../components/DateInput'

/** Money moves between two accounts (versement, retrait or virement), as POST /api/tresorerie/virements. */
export function TransferForm({ comptes, onDone }: { comptes: Compte[]; onDone: () => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const active = comptes.filter((c) => c.actif)
  const caisse = active.find((c) => c.type === 'CAISSE')?.id ?? null
  const banque = (active.find((c) => c.type === 'BANQUE' && c.par_defaut) ?? active.find((c) => c.type === 'BANQUE'))?.id ?? null
  const [f, setF] = useState({ src: caisse as number | null, dst: banque as number | null, montant: '', date: isoToday(), reference: '', libelle: '' })
  const [err, setErr] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))
  const opts = active.map((c) => ({ value: c.id, label: c.nom }))
  const src = active.find((c) => c.id === f.src)
  const dst = active.find((c) => c.id === f.dst)
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<{ numero: string }>('/api/tresorerie/virements', { method: 'POST', body }),
    onSuccess: () => { refreshAccounts(qc); onDone() },
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    if (f.src === null || f.dst === null) return setErr(t('acct.form.required'))
    if (f.src === f.dst) return setErr(t('acct.tr.sameAccount'))
    const montant = Number(f.montant)
    if (!(montant > 0)) return setErr(t('acct.tr.amountRequired'))
    const body: Record<string, unknown> = { compte_source_id: f.src, compte_dest_id: f.dst, montant, date_virement: f.date || null }
    if (f.reference.trim()) body.reference = f.reference.trim()
    if (f.libelle.trim()) body.libelle = f.libelle.trim()
    try { await save.mutateAsync(body) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('acct.tr.from')} htmlFor="acct-tr-src"><SmartSelect id="acct-tr-src" options={opts} value={f.src} onChange={(v) => set('src', v === null ? null : Number(v))} /></Field>
        <Field label={t('acct.tr.to')} htmlFor="acct-tr-dst"><SmartSelect id="acct-tr-dst" options={opts} value={f.dst} onChange={(v) => set('dst', v === null ? null : Number(v))} /></Field>
        <Field label={t('acct.mv.amount')} htmlFor="acct-tr-montant"><input id="acct-tr-montant" inputMode="decimal" value={f.montant} onChange={(e) => set('montant', e.target.value)} className={`${inputCls} num`} /></Field>
        <Field label={t('acct.tr.date')} htmlFor="acct-tr-date"><DateInput id="acct-tr-date" value={f.date} onChange={(e) => set('date', e.target.value)} className={inputCls} /></Field>
        <Field label={t('acct.tr.reference')} htmlFor="acct-tr-ref"><input id="acct-tr-ref" value={f.reference} onChange={(e) => set('reference', e.target.value)} placeholder={t('acct.tr.refHint')} className={inputCls} /></Field>
        <Field label={t('acct.tr.libelle')} htmlFor="acct-tr-libelle"><input id="acct-tr-libelle" value={f.libelle} onChange={(e) => set('libelle', e.target.value)} className={inputCls} /></Field>
      </div>
      {src && dst && f.src !== f.dst && <p className="text-sm text-muted">{t('acct.tr.preview', { type: t(`acct.vt.${virementType(src, dst)}`) })}</p>}
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <button type="submit" disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('acct.tr.save')}</button>
    </form>
  )
}

/** Detail of one transfer; cancelling it (CHIEF roles) writes reversals and needs a reason. */
export function TransferDetail({ v, canChief, onClose }: { v: Virement; canChief: boolean; onClose: () => void }) {
  const { t, i18n } = useT()
  const refresh = useRefresh()
  const [cancelling, setCancelling] = useState(false)
  const cancel = useMutation({
    mutationFn: (motif: string) => api(`/api/tresorerie/virements/${v.id}/annuler`, { method: 'POST', body: { motif } }),
    onSuccess: () => { refresh(); onClose() },
  })
  return (
    <div className="space-y-5">
      <dl className="grid gap-3 sm:grid-cols-2">
        <div><dt className="text-sm text-muted">{t('acct.tr.date')}</dt><dd>{fmtDay(v.date_virement)}</dd></div>
        <div><dt className="text-sm text-muted">{t('acct.tr.type')}</dt><dd>{t(`acct.vt.${v.type}`)}</dd></div>
        <div><dt className="text-sm text-muted">{t('acct.tr.from')}</dt><dd>{v.source_nom}</dd></div>
        <div><dt className="text-sm text-muted">{t('acct.tr.to')}</dt><dd>{v.dest_nom}</dd></div>
        <div><dt className="text-sm text-muted">{t('acct.tr.amount')}</dt><dd className="num font-semibold">{tnd(v.montant, i18n.language)}</dd></div>
        <div><dt className="text-sm text-muted">{t('acct.tr.reference')}</dt><dd className="num">{v.reference ?? ''}</dd></div>
      </dl>
      {canChief && v.statut === 'VALIDE' && (
        cancelling ? (
          <MotifForm confirmLabel={t('acct.tr.cancelConfirm')} pending={cancel.isPending}
            error={cancel.error ? (cancel.error as Error).message : undefined} onConfirm={(motif) => cancel.mutate(motif)} />
        ) : (
          <button type="button" onClick={() => setCancelling(true)} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('acct.tr.cancelAsk')}</button>
        )
      )}
    </div>
  )
}

/** The list of internal transfers, with facets. Clicking a row opens its detail. */
export function TransfersTab({ rows, loading, onOpen, lang }: { rows: Virement[]; loading: boolean; onOpen: (v: Virement) => void; lang: string }) {
  const { t } = useT()
  const cols: Col<Virement>[] = [
    { id: 'numero', header: t('acct.tr.numero'), accessor: (v) => v.numero, cell: (v) => <span className="num">{v.numero}</span> },
    { id: 'date', header: t('acct.tr.date'), accessor: (v) => v.date_virement, cell: (v) => fmtDay(v.date_virement) },
    { id: 'type', header: t('acct.tr.type'), accessor: (v) => v.type, cell: (v) => t(`acct.vt.${v.type}`) },
    { id: 'source', header: t('acct.tr.from'), accessor: (v) => v.source_nom },
    { id: 'dest', header: t('acct.tr.to'), accessor: (v) => v.dest_nom },
    { id: 'reference', header: t('acct.tr.reference'), accessor: (v) => v.reference },
    { id: 'montant', header: t('acct.tr.amount'), numeric: true, accessor: (v) => Number(v.montant), cell: (v) => tnd(v.montant, lang) },
    { id: 'statut', header: t('acct.tr.status'), accessor: (v) => v.statut, cell: (v) => <StatusBadge kind="acct" value={v.statut} /> },
  ]
  return (
    <DataTable id="acct-transfers" rows={rows} columns={cols} getRowId={(v) => v.id} loading={loading} onRowClick={onOpen} exportName="virements-internes"
      facets={[
        { id: 'type', label: t('acct.tr.filterType'), accessor: (v) => v.type, format: (x) => t(`acct.vt.${x}`) },
        { id: 'statut', label: t('acct.tr.filterStatus'), accessor: (v) => v.statut, format: (x) => t(`status.acct.${x}`) },
      ]}
    />
  )
}
