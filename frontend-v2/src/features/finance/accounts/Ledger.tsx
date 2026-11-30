import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { api, openDocument } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { MANUAL_CATEGORIES, fmtDay, refreshAccounts, tnd, useRefresh, useReleve, type Compte, type Mouvement } from './api'
import { MotifForm } from './MotifForm'
import { DateInput } from '../../../components/DateInput'

/** Movements that a user may move to another account: payments only (not transfers, cash counts or manual lines). */
const NOT_MOVABLE = ['VIR', 'ARR', 'MAN']

type Pending = { kind: 'new' } | { kind: 'move'; mvt: Mouvement } | { kind: 'cancel'; mvt: Mouvement } | null

/** Journal of one account: statement for a period, reconciliation flags, manual movements, reversals, CSV export. */
export function Ledger({ compte, comptes, canChief }: { compte: Compte; comptes: Compte[]; canChief: boolean }) {
  const { t, i18n } = useT()
  const lang = i18n.language
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const [pending, setPending] = useState<Pending>(null)
  const [csvErr, setCsvErr] = useState('')
  const rel = useReleve(compte.id, du || undefined, au || undefined)
  const refresh = useRefresh()
  const toggle = useMutation({
    mutationFn: ({ id, on }: { id: number; on: boolean }) => api(`/api/tresorerie/mouvements/${id}/rapprocher`, { method: 'PUT', body: { rapproche: on } }),
    onSuccess: () => refresh(),
  })
  const r = rel.data
  const rows = r?.mouvements ?? []
  const reversed = new Set(rows.filter((m) => m.nature === 'ANNUL' && m.contrepasse_de).map((m) => m.contrepasse_de))
  const canMove = (m: Mouvement) => !m.rapproche && m.nature === 'ORIG' && !!m.source_type && !NOT_MOVABLE.includes(m.source_type)
  const canCancel = (m: Mouvement) => canChief && m.source_type === 'MAN' && m.nature === 'ORIG' && !reversed.has(m.id)
  const label = (cat: string | null) => (cat ? t(`acct.cat.${cat}`, { defaultValue: cat }) : '')

  const cols: Col<Mouvement>[] = [
    { id: 'date', header: t('acct.mv.date'), accessor: (m) => m.date_mvt, cell: (m) => fmtDay(m.date_mvt) },
    { id: 'libelle', header: t('acct.ledger.colLabel'), accessor: (m) => m.libelle, cell: (m) => (
      <div>
        <div>{m.libelle}</div>
        <div className="text-xs text-muted">{label(m.categorie)}</div>
      </div>
    ) },
    { id: 'tiers', header: t('acct.ledger.colThird'), accessor: (m) => m.tiers },
    { id: 'reference', header: t('acct.ledger.colRef'), accessor: (m) => m.reference, cell: (m) => <span className="num text-sm">{m.reference}</span> },
    { id: 'origine', header: t('acct.ledger.colOrigin'), accessor: (m) => (m.source_type ? t(`acct.src.${m.source_type}`, { defaultValue: m.source_type }) : null), hidden: true },
    { id: 'entree', header: t('acct.ledger.colIn'), numeric: true, accessor: (m) => (m.sens === 'ENTREE' ? Number(m.montant) : null), cell: (m) => (m.sens === 'ENTREE' ? <span className="text-success">{tnd(m.montant, lang)}</span> : '') },
    { id: 'sortie', header: t('acct.ledger.colOut'), numeric: true, accessor: (m) => (m.sens === 'SORTIE' ? Number(m.montant) : null), cell: (m) => (m.sens === 'SORTIE' ? <span className="text-danger">{tnd(m.montant, lang)}</span> : '') },
    { id: 'solde', header: t('acct.ledger.colBalance'), numeric: true, accessor: (m) => Number(m.solde), cell: (m) => <span className={Number(m.solde) < 0 ? 'font-semibold text-danger' : 'font-semibold'}>{tnd(m.solde, lang)}</span> },
    { id: 'rapproche', header: t('acct.ledger.colReconciled'), accessor: (m) => (m.rapproche ? 'RAPPROCHE' : 'NON_RAPPROCHE'), cell: (m) => (
      <input type="checkbox" checked={m.rapproche} aria-label={t('acct.ledger.reconciled')} onChange={(e) => toggle.mutate({ id: m.id, on: e.target.checked })} className="size-4" />
    ) },
    { id: 'actions', header: t('acct.ledger.colActions'), sortable: false, accessor: () => null, cell: (m) => (
      <span className="flex flex-wrap gap-2 whitespace-nowrap">
        {canMove(m) && <button type="button" onClick={() => setPending({ kind: 'move', mvt: m })} className="text-sm text-accent hover:underline">{t('acct.move.open')}</button>}
        {canCancel(m) && <button type="button" onClick={() => setPending({ kind: 'cancel', mvt: m })} className="text-sm text-danger hover:underline">{t('acct.cancel.ask')}</button>}
      </span>
    ) },
  ]

  async function exportCsv() {
    setCsvErr('')
    const qs = new URLSearchParams({ ...(du ? { du } : {}), ...(au ? { au } : {}) }).toString()
    try { await openDocument(`/api/tresorerie/comptes/${compte.id}/releve.csv${qs ? `?${qs}` : ''}`) } catch (e) { setCsvErr((e as Error).message) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('acct.ledger.from')} htmlFor="acct-du"><DateInput id="acct-du" value={du || r?.du || ''} onChange={(e) => setDu(e.target.value)} className={inputCls} /></Field>
        <Field label={t('acct.ledger.to')} htmlFor="acct-au"><DateInput id="acct-au" value={au || r?.au || ''} onChange={(e) => setAu(e.target.value)} className={inputCls} /></Field>
        <button type="button" onClick={exportCsv} className="rounded-md border border-line px-3 py-2 hover:border-accent">{t('acct.ledger.csv')}</button>
        {canChief && (
          <button type="button" onClick={() => setPending({ kind: 'new' })} className="ml-auto inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">
            <Plus size={16} aria-hidden />{t('acct.ledger.add')}
          </button>
        )}
      </div>
      {csvErr && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{csvErr}</p>}
      {toggle.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{(toggle.error as Error).message}</p>}

      {pending?.kind === 'new' && <Panel title={t('acct.ledger.add')} onClose={() => setPending(null)}><MovementForm compte={compte} comptes={comptes} onDone={() => setPending(null)} /></Panel>}
      {pending?.kind === 'move' && <Panel title={t('acct.move.title')} onClose={() => setPending(null)}><MoveForm mvt={pending.mvt} comptes={comptes} onDone={() => setPending(null)} /></Panel>}
      {pending?.kind === 'cancel' && (
        <Panel title={t('acct.cancel.title', { label: pending.mvt.libelle ?? '' })} onClose={() => setPending(null)}>
          <CancelForm mvt={pending.mvt} onDone={() => setPending(null)} />
        </Panel>
      )}

      {rel.error ? <QueryError error={rel.error} onRetry={() => rel.refetch()} /> : (
        <>
          {r && (
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span>{t('acct.ledger.opening')} : <b className="num">{tnd(r.solde_ouverture, lang)}</b></span>
              <span>{t('acct.ledger.in')} : <b className="num text-success">{tnd(r.total_entrees, lang)}</b></span>
              <span>{t('acct.ledger.out')} : <b className="num text-danger">{tnd(r.total_sorties, lang)}</b></span>
              <span>{t('acct.ledger.closing')} : <b className="num">{tnd(r.solde_cloture, lang)}</b></span>
            </div>
          )}
          <DataTable id="acct-ledger" rows={rows} columns={cols} getRowId={(m) => m.id} loading={rel.isLoading} exportName={`journal-${compte.code}`}
            facets={[
              { id: 'rapproche', label: t('acct.ledger.filterReconciled'), accessor: (m) => (m.rapproche ? 'RAPPROCHE' : 'NON_RAPPROCHE'), format: (v) => t(`status.acct.${v}`) },
              { id: 'sens', label: t('acct.ledger.filterSens'), accessor: (m) => m.sens, format: (v) => t(`acct.mv.${v}`) },
            ]} />
        </>
      )}
      <p className="text-sm text-muted">{t('acct.mv.hint')}</p>
    </div>
  )
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useT()
  return (
    <section className="rounded-xl border border-line bg-surface-2 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="font-semibold">{title}</h3>
        <button type="button" onClick={onClose} className="text-sm text-muted hover:text-fg">{t('acct.close')}</button>
      </div>
      {children}
    </section>
  )
}

function MovementForm({ compte, comptes, onDone }: { compte: Compte; comptes: Compte[]; onDone: () => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const [f, setF] = useState({ compte: compte.id as number | null, date: isoToday(), sens: 'SORTIE', categorie: 'FRAIS_BANCAIRES', montant: '', libelle: '', tiers: '', reference: '' })
  const [err, setErr] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))
  const accounts = comptes.filter((c) => c.actif).map((c) => ({ value: c.id, label: c.nom }))
  const sensOpts = (['ENTREE', 'SORTIE'] as const).map((v) => ({ value: v, label: t(`acct.mv.${v}`) }))
  const catOpts = MANUAL_CATEGORIES.map((c) => ({ value: c, label: t(`acct.cat.${c}`) }))
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/api/tresorerie/mouvements', { method: 'POST', body }),
    onSuccess: () => { refreshAccounts(qc); onDone() },
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    const montant = Number(f.montant)
    if (!(montant > 0)) return setErr(t('acct.mv.amountRequired'))
    if (f.libelle.trim().length < 3) return setErr(t('acct.mv.labelRequired'))
    const body: Record<string, unknown> = { compte_id: f.compte, date_mvt: f.date || null, sens: f.sens, categorie: f.categorie, montant, libelle: f.libelle.trim() }
    if (f.tiers.trim()) body.tiers = f.tiers.trim()
    if (f.reference.trim()) body.reference = f.reference.trim()
    try { await save.mutateAsync(body) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" noValidate>
      <Field label={t('acct.mv.account')} htmlFor="acct-mv-compte"><SmartSelect id="acct-mv-compte" options={accounts} value={f.compte} onChange={(v) => set('compte', v === null ? null : Number(v))} /></Field>
      <Field label={t('acct.mv.date')} htmlFor="acct-mv-date"><DateInput id="acct-mv-date" value={f.date} onChange={(e) => set('date', e.target.value)} className={inputCls} /></Field>
      <Field label={t('acct.mv.sens')} htmlFor="acct-mv-sens"><SmartSelect id="acct-mv-sens" options={sensOpts} value={f.sens} onChange={(v) => set('sens', v === 'ENTREE' ? 'ENTREE' : 'SORTIE')} /></Field>
      <Field label={t('acct.mv.category')} htmlFor="acct-mv-cat"><SmartSelect id="acct-mv-cat" options={catOpts} value={f.categorie} onChange={(v) => set('categorie', v === null ? 'AUTRE' : String(v))} /></Field>
      <Field label={t('acct.mv.amount')} htmlFor="acct-mv-montant"><input id="acct-mv-montant" inputMode="decimal" value={f.montant} onChange={(e) => set('montant', e.target.value)} className={`${inputCls} num`} /></Field>
      <Field label={t('acct.mv.reference')} htmlFor="acct-mv-ref"><input id="acct-mv-ref" value={f.reference} onChange={(e) => set('reference', e.target.value)} className={inputCls} /></Field>
      <Field label={t('acct.mv.label')} htmlFor="acct-mv-libelle" className="sm:col-span-2"><input id="acct-mv-libelle" value={f.libelle} onChange={(e) => set('libelle', e.target.value)} placeholder={t('acct.mv.labelHint')} className={inputCls} /></Field>
      <Field label={t('acct.mv.third')} htmlFor="acct-mv-tiers" className="sm:col-span-2"><input id="acct-mv-tiers" value={f.tiers} onChange={(e) => set('tiers', e.target.value)} className={inputCls} /></Field>
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
      <div className="sm:col-span-2">
        <button type="submit" disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('acct.mv.save')}</button>
      </div>
    </form>
  )
}

function MoveForm({ mvt, comptes, onDone }: { mvt: Mouvement; comptes: Compte[]; onDone: () => void }) {
  const { t } = useT()
  const refresh = useRefresh()
  const [dest, setDest] = useState<number | null>(null)
  const [err, setErr] = useState('')
  const opts = comptes.filter((c) => c.actif && c.id !== mvt.compte_id).map((c) => ({ value: c.id, label: c.nom }))
  const move = useMutation({
    mutationFn: () => api(`/api/tresorerie/mouvements/${mvt.id}/compte`, { method: 'PUT', body: { compte_id: dest } }),
    onSuccess: () => { refresh(); onDone() },
  })
  async function run() {
    setErr('')
    if (dest === null) return setErr(t('acct.move.pick'))
    try { await move.mutateAsync() } catch (x) { setErr((x as Error).message) }
  }
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-56 flex-1">
        <Field label={t('acct.move.pick')} htmlFor="acct-move-dest"><SmartSelect id="acct-move-dest" options={opts} value={dest} onChange={(v) => setDest(v === null ? null : Number(v))} /></Field>
      </div>
      <button type="button" onClick={run} disabled={move.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('acct.move.ok')}</button>
      {err && <p role="alert" className="w-full rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
    </div>
  )
}

function CancelForm({ mvt, onDone }: { mvt: Mouvement; onDone: () => void }) {
  const { t } = useT()
  const refresh = useRefresh()
  const cancel = useMutation({
    mutationFn: (motif: string) => api(`/api/tresorerie/mouvements/${mvt.id}/annuler`, { method: 'POST', body: { motif } }),
    onSuccess: () => { refresh(); onDone() },
  })
  return (
    <MotifForm confirmLabel={t('acct.cancel.confirm')} pending={cancel.isPending} error={cancel.error ? (cancel.error as Error).message : undefined} onConfirm={(motif) => cancel.mutate(motif)} />
  )
}
