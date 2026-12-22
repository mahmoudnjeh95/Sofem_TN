import { Flash } from '../../../components/Flash'
import { useMemo, useState } from 'react'
import { Ban, Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { money } from '../../../lib/format'
import { MODES, accountOptions, isChief, useComptes, useEmployes, type Avance } from './api'
import { alertCls, btn, btnPrimary, CancelPanel } from './Panels'
import { DateInput } from '../../../components/DateInput'
import { useSearchParams } from 'react-router-dom'

type F = { employe: number | null; montant: string; date: string; mode: string; compte: number | null; notes: string }
const FORM = 'pay-adv-form'
const empty = (): F => ({ employe: null, montant: '', date: isoToday(), mode: 'ESPECES', compte: null, notes: '' })

export function AvancesTab() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const chief = isChief()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['paie', 'avances'], queryFn: () => api<Avance[]>('/api/paie/avances') })
  const emps = useEmployes()
  const comptes = useComptes()
  // "New advance" on an employee sheet arrives here with the person chosen.
  const [params] = useSearchParams()
  const preset = Number(params.get('employe')) || null
  const [open, setOpen] = useState(!!preset)
  const [f, setF] = useState<F>(() => ({ ...empty(), employe: preset }))
  const [err, setErr] = useState('')
  const [fe, setFe] = useState<{ employe?: string; montant?: string }>({})
  const [note, setNote] = useState('')
  const [cancelling, setCancelling] = useState<Avance | null>(null)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['paie'] })
  const $ = (n: number) => money(Number(n), 'TND', i18n.language)

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { employe_id: f.employe, montant: Number(f.montant), mode_paiement: f.mode }
      if (f.date) body.date_avance = f.date
      if (f.compte !== null) body.compte_id = f.compte
      if (f.notes.trim()) body.notes = f.notes.trim()
      return api<{ id: number; numero: string }>('/api/paie/avances', { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setNote('')
    const errs: typeof fe = {}
    if (f.employe === null) errs.employe = t('pay.adv.employeeRequired')
    if (!(Number(f.montant) > 0)) errs.montant = t('pay.adv.amountInvalid')
    setFe(errs)
    if (Object.keys(errs).length) return
    try { const r = await save.mutateAsync(); setNote(t('pay.adv.created', { numero: r.numero })); setOpen(false) } catch (x) { setErr((x as Error).message) }
  }
  async function onCancel(motif: string) {
    await api(`/api/paie/avances/${cancelling!.id}/annuler`, { method: 'POST', body: { motif } })
    setCancelling(null); setNote(t('pay.adv.cancelled')); await refresh()
  }

  const empOptions = useMemo(() => (emps.data ?? []).filter((e) => e.actif).map((e) => ({ value: e.id, label: `${e.nom} ${e.prenom ?? ''}`.trim() + ` (${e.matricule})` })), [emps.data])
  const modeOptions = MODES.map((m) => ({ value: m, label: t(`pay.mode.${m}`) }))
  const columns: Col<Avance>[] = [
    { id: 'numero', header: t('pay.adv.numero'), accessor: (a) => a.numero, cell: (a) => <span className="num font-medium">{a.numero}</span> },
    { id: 'date', header: t('pay.adv.date'), accessor: (a) => a.date_avance?.slice(0, 10) },
    { id: 'employe', header: t('pay.adv.employee'), accessor: (a) => a.employe_nom.trim() },
    { id: 'mode', header: t('pay.mode'), accessor: (a) => a.mode_paiement, cell: (a) => t(`pay.mode.${a.mode_paiement}`, { defaultValue: a.mode_paiement }) },
    { id: 'montant', header: t('pay.adv.amount'), accessor: (a) => a.montant, numeric: true, cell: (a) => <span className="num">{$(a.montant)}</span> },
    { id: 'deduit', header: t('pay.adv.deducted'), accessor: (a) => a.montant_deduit, numeric: true, cell: (a) => <span className="num">{$(a.montant_deduit)}</span> },
    { id: 'reste', header: t('pay.adv.rest'), accessor: (a) => a.reste, numeric: true, cell: (a) => <span className="num font-semibold">{$(a.reste)}</span> },
    { id: 'sur', header: t('pay.adv.onSlip'), accessor: (a) => a.deduite_sur },
    { id: 'statut', header: t('pay.col.status'), accessor: (a) => a.statut, cell: (a) => <StatusBadge kind="pay" value={a.statut} /> },
    { id: 'act', header: t('pay.col.actions'), accessor: () => '', sortable: false, cell: (a) => (chief && a.statut === 'VALIDE' && !Number(a.montant_deduit) ? <button type="button" aria-label={t('pay.adv.cancel')} title={t('pay.adv.cancel')} onClick={() => { setNote(''); setCancelling(a) }} className="rounded p-1.5 text-danger hover:bg-danger-bg"><Ban size={16} aria-hidden /></button> : null) },
  ]
  if (error) return <QueryError error={error} onRetry={() => refetch()} />
  return (
    <div>
      <Flash text={note} className="mb-3" />
      {cancelling && <CancelPanel title={t('pay.adv.cancelTitle', { numero: cancelling.numero })} onConfirm={onCancel} onClose={() => setCancelling(null)} />}
      <DataTable id="pay-avances" rows={data ?? []} columns={columns} getRowId={(a) => a.id} loading={isLoading} exportName="avances-salaire"
        actions={<button type="button" onClick={() => { setF(empty()); setErr(''); setFe({}); setOpen(true) }} className={`${btnPrimary} inline-flex items-center gap-2`}><Plus size={16} aria-hidden />{t('pay.adv.new')}</button>}
        facets={[{ id: 'statut', label: t('pay.adv.filterStatus'), accessor: (a) => a.statut, format: (v) => t(`status.pay.${v}`, { defaultValue: String(v) }) }, { id: 'employe', label: t('pay.adv.filterEmployee'), accessor: (a) => a.employe_nom.trim() }]} />
      <Drawer open={open} onOpenChange={setOpen} title={t('pay.adv.new')}
        footer={<><button type="button" onClick={() => setOpen(false)} className={btn}>{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className={btnPrimary}>{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <form id={FORM} onSubmit={submit} className="grid gap-4" noValidate>
            <Field label={t('pay.adv.employee')} htmlFor="pa-emp"><SmartSelect id="pa-emp" options={empOptions} value={f.employe} loading={emps.isLoading} onChange={(v) => set('employe', v === null ? null : Number(v))} />{fe.employe && <p className="mt-1 text-sm text-danger">{fe.employe}</p>}</Field>
            <Field label={t('pay.adv.amount')} htmlFor="pa-montant"><input id="pa-montant" inputMode="decimal" value={f.montant} onChange={(e) => set('montant', e.target.value)} className={inputCls} />{fe.montant && <p className="mt-1 text-sm text-danger">{fe.montant}</p>}</Field>
            <Field label={t('pay.adv.date')} htmlFor="pa-date"><DateInput id="pa-date" value={f.date} onChange={(e) => set('date', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.mode')} htmlFor="pa-mode"><SmartSelect id="pa-mode" options={modeOptions} value={f.mode} onChange={(v) => setF((s) => ({ ...s, mode: v === null ? 'ESPECES' : String(v), compte: null }))} /></Field>
            <Field label={t('pay.account')} htmlFor="pa-compte"><SmartSelect id="pa-compte" options={accountOptions(comptes.data?.comptes, f.mode)} value={f.compte} clearable loading={comptes.isLoading} placeholder={t('pay.accountDefault')} onChange={(v) => set('compte', v === null ? null : Number(v))} /></Field>
            <Field label={t('pay.adv.notes')} htmlFor="pa-notes"><textarea id="pa-notes" rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} className={inputCls} /></Field>
            {err && <p role="alert" className={alertCls}>{err}</p>}
          </form>
        )}
      </Drawer>
    </div>
  )
}
