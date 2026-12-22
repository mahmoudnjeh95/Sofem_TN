import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { LineGrid, type GridCol } from '../../../components/line-grid'
import { parseNumber } from '../../../components/line-grid/gridLogic'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { money, fmtDate } from '../../../lib/format'
import { useClients } from '../../../lib/queries'
import { METHODES, r3, useOpenInvoices, type Plan, type PlanDetail, type PlanLigne } from './paymentsApi'
import { useConfirm } from '../../../components/confirmContext'
import { DateInput } from '../../../components/DateInput'

const NEED_REF = ['TRAITE', 'CHEQUE']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const FORM = 'venc-ech-form'
const err = (e: unknown) => (e as Error).message
const num = (s: string) => Number(s.replace(',', '.')) || 0

export function EcheanciersPage() {
  const { t, i18n } = useT()
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['echeanciers'], queryFn: () => api<Plan[]>('/api/echeanciers') })
  const [curId, setCurId] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const name = (p: Plan) => p.client_nom_live ?? p.client_nom
  const columns: Col<Plan>[] = [
    { id: 'numero', header: t('venc.ech.number'), accessor: (p) => p.numero, cell: (p) => <span className="num font-medium">{p.numero}</span> },
    { id: 'client', header: t('venc.client'), accessor: name },
    { id: 'total', header: t('venc.ech.total'), numeric: true, accessor: (p) => p.montant_total, cell: (p) => <span className="num">{fmt(p.montant_total)}</span> },
    { id: 'encaisse', header: t('venc.ech.collected'), numeric: true, accessor: (p) => p.montant_encaisse, cell: (p) => <span className="num">{fmt(p.montant_encaisse)}</span> },
    { id: 'nb', header: t('venc.ech.count'), numeric: true, accessor: (p) => p.nb_echeances },
    { id: 'first', header: t('venc.ech.first'), accessor: (p) => (p.premiere_echeance ?? '').slice(0, 10) },
    { id: 'statut', header: t('venc.status'), accessor: (p) => p.statut, cell: (p) => <StatusBadge kind="venc" value={p.statut} /> },
  ]
  const statusLabel = (v: string | number) => t(`status.venc.${v}`, { defaultValue: String(v) })
  return (
    <div>
      <PageHeader title={t('nav.i.paymentPlans')} subtitle={t('venc.ech.subtitle')}
        actions={<button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('venc.ech.new')}</button>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="venc-ech" rows={data ?? []} columns={columns} getRowId={(p) => p.id} loading={isLoading} onRowClick={(p) => setCurId(p.id)} exportName="echeanciers"
          facets={[{ id: 'statut', label: t('venc.status'), accessor: (p) => p.statut, format: statusLabel }, { id: 'client', label: t('venc.client'), accessor: name }]} />
      )}
      <Drawer open={curId !== null} onOpenChange={(o) => !o && setCurId(null)} title={t('venc.ech.detail')} width="max-w-3xl">
        {curId !== null && <PlanPanel id={curId} onGone={() => setCurId(null)} />}
      </Drawer>
      <Drawer open={creating} onOpenChange={setCreating} title={t('venc.ech.new')} width="max-w-4xl"
        footer={<><button type="button" onClick={() => setCreating(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('common.save')}</button></>}>
        {creating && <PlanForm onDone={() => setCreating(false)} />}
      </Drawer>
    </div>
  )
}

type Draft = { date_echeance: string; montant?: number; instrument: string; reference: string; banque: string }

function PlanForm({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const clients = useClients()
  const [clientId, setClientId] = useState<number | null>(null)
  const [total, setTotal] = useState('')
  const [acompte, setAcompte] = useState('')
  const [mode, setMode] = useState('NB')
  const [nb, setNb] = useState('3')
  const [each, setEach] = useState('')
  const [periode, setPeriode] = useState('1')
  const [first, setFirst] = useState(isoToday())
  const [instrument, setInstrument] = useState('TRAITE')
  const [banque, setBanque] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Draft[] | null>(null)
  const [msg, setMsg] = useState('')
  const inv = useOpenInvoices(clientId, '/api/echeanciers')
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const clientOptions = useMemo(() => (clients.data ?? []).map((c) => ({ value: c.id, label: c.nom })), [clients.data])
  const instOptions = METHODES.map((v) => ({ value: v, label: t(`venc.method.${v}`) }))
  const modeOptions = [{ value: 'NB', label: t('venc.ech.modeNb') }, { value: 'MONTANT', label: t('venc.ech.modeAmount') }]
  const totalN = r3(num(total))
  const sum = r3((lines ?? []).reduce((s, l) => s + (l.montant ?? 0), 0))
  const balanced = lines !== null && Math.abs(sum - totalN) <= 0.001

  const preview = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { montant_total: totalN, acompte: r3(num(acompte)), periode_mois: Number(periode) || 1, premiere_echeance: first, instrument_defaut: instrument, mode }
      if (banque.trim()) body.banque = banque.trim()
      if (mode === 'NB') body.nb_echeances = Number(nb) || 0
      else body.montant_echeance = r3(num(each))
      return api<{ lignes: PlanLigne[] }>('/api/echeanciers/preview', { method: 'POST', body })
    },
  })
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        client_id: clientId, montant_total: totalN, acompte: r3(num(acompte)), periode_mois: Number(periode) || 1,
        lignes: (lines ?? []).map((l, i) => ({ rang: i + 1, date_echeance: l.date_echeance, montant: r3(l.montant ?? 0), instrument: l.instrument, reference: l.reference.trim(), banque: l.banque.trim() })),
      }
      if (notes.trim()) body.notes = notes.trim()
      return api('/api/echeanciers', { method: 'POST', body })
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['echeanciers'] }); qc.invalidateQueries({ queryKey: ['factures'] }) },
  })
  async function generate() {
    setMsg('')
    if (!clientId) return setMsg(t('venc.ech.needClient'))
    if (totalN <= 0) return setMsg(t('venc.ech.needTotal'))
    try {
      const r = await preview.mutateAsync()
      setLines(r.lignes.map((l) => ({ date_echeance: l.date_echeance.slice(0, 10), montant: Number(l.montant), instrument: l.instrument, reference: l.reference ?? '', banque: l.banque ?? '' })))
    } catch (x) { setMsg(err(x)) }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg('')
    if (!clientId || !lines || lines.length === 0) return setMsg(t('venc.ech.needLines'))
    if (!balanced) return setMsg(t('venc.ech.unbalanced', { sum: fmt(sum), total: fmt(totalN) }))
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]
      if (!DATE_RE.test(l.date_echeance)) return setMsg(t('venc.ech.badDate', { n: i + 1 }))
      if ((l.montant ?? 0) <= 0) return setMsg(t('venc.ech.badAmount', { n: i + 1 }))
      if (NEED_REF.includes(l.instrument) && !l.reference.trim()) return setMsg(t('venc.ech.needRef', { n: i + 1 }))
    }
    try { await save.mutateAsync(); onDone() } catch (x) { setMsg(err(x)) }
  }
  const patch = (i: number, c: string, v: string | number | null | undefined) =>
    setLines((ls) => (ls ?? []).map((l, j) => (j !== i ? l : c === 'montant' ? { ...l, montant: typeof v === 'number' ? v : typeof v === 'string' ? parseNumber(v) : undefined } : { ...l, [c]: v == null ? '' : String(v) })))
  const cols: GridCol<Draft>[] = [
    { id: 'date_echeance', header: t('venc.dueDate'), kind: 'text', width: 'w-36', ariaLabel: t('venc.dueDate'), placeholder: 'AAAA-MM-JJ', value: (l) => l.date_echeance },
    { id: 'montant', header: t('venc.amount'), kind: 'number', align: 'right', width: 'w-36', ariaLabel: t('venc.amount'), value: (l) => l.montant },
    { id: 'instrument', header: t('venc.ech.instrument'), kind: 'select', width: 'w-40', ariaLabel: t('venc.ech.instrument'), options: instOptions, value: (l) => l.instrument },
    { id: 'reference', header: t('venc.enc.reference'), kind: 'text', width: 'w-40', ariaLabel: t('venc.enc.reference'), value: (l) => l.reference },
    { id: 'banque', header: t('venc.bank'), kind: 'text', ariaLabel: t('venc.bank'), value: (l) => l.banque },
  ]
  return (
    <form id={FORM} onSubmit={submit} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('venc.client')} htmlFor="ec-client" className="sm:col-span-2"><SmartSelect id="ec-client" options={clientOptions} value={clientId} loading={clients.isLoading} clearable onChange={(v) => { setClientId(v === null ? null : Number(v)); setLines(null) }} /></Field>
        <div className="self-end text-sm text-muted">{clientId && inv.data ? <>{t('venc.ech.dueTotal')} : <button type="button" onClick={() => setTotal(String(inv.data!.total_du))} className="num font-medium text-accent hover:underline">{fmt(inv.data.total_du)}</button> ({inv.data.factures.length} {t('venc.ech.invoices')})</> : null}</div>
        <Field label={t('venc.ech.total')} htmlFor="ec-total"><input id="ec-total" inputMode="decimal" value={total} onChange={(e) => { setTotal(e.target.value); setLines(null) }} className={inputCls} /></Field>
        <Field label={t('venc.ech.deposit')} htmlFor="ec-acompte"><input id="ec-acompte" inputMode="decimal" value={acompte} onChange={(e) => { setAcompte(e.target.value); setLines(null) }} className={inputCls} /></Field>
        <Field label={t('venc.ech.first')} htmlFor="ec-first"><DateInput id="ec-first" value={first} onChange={(e) => setFirst(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.ech.mode')} htmlFor="ec-mode"><SmartSelect id="ec-mode" options={modeOptions} value={mode} onChange={(v) => setMode(v === null ? 'NB' : String(v))} /></Field>
        {mode === 'NB'
          ? <Field label={t('venc.ech.count')} htmlFor="ec-nb"><input id="ec-nb" inputMode="numeric" value={nb} onChange={(e) => setNb(e.target.value)} className={inputCls} /></Field>
          : <Field label={t('venc.ech.each')} htmlFor="ec-each"><input id="ec-each" inputMode="decimal" value={each} onChange={(e) => setEach(e.target.value)} className={inputCls} /></Field>}
        <Field label={t('venc.ech.period')} htmlFor="ec-period"><input id="ec-period" inputMode="numeric" value={periode} onChange={(e) => setPeriode(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.ech.defaultInstrument')} htmlFor="ec-inst"><SmartSelect id="ec-inst" options={instOptions} value={instrument} onChange={(v) => setInstrument(v === null ? 'TRAITE' : String(v))} /></Field>
        <Field label={t('venc.bank')} htmlFor="ec-banque"><input id="ec-banque" value={banque} onChange={(e) => setBanque(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.notes')} htmlFor="ec-notes" className="sm:col-span-3"><input id="ec-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
      </div>
      <button type="button" onClick={generate} disabled={preview.isPending} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent disabled:opacity-60">{t('venc.ech.generate')}</button>
      {lines && (
        <section className="space-y-2">
          <LineGrid rows={lines} columns={cols} minWidth="min-w-[760px]" addLabel={t('venc.ech.addLine')} removeLabel={t('venc.ech.removeLine')}
            onCell={(i, c, v) => patch(i, c, v)}
            onAdd={() => setLines((ls) => [...(ls ?? []), { date_echeance: '', montant: undefined, instrument, reference: '', banque: '' }])}
            onRemove={(i) => setLines((ls) => (ls ?? []).filter((_, j) => j !== i))} />
          <p className={`text-sm ${balanced ? 'text-success' : 'text-danger'}`}>{t('venc.ech.sumLines')} : <span className="num font-medium">{fmt(sum)}</span> / <span className="num">{fmt(totalN)}</span> {balanced ? t('venc.ech.balanced') : `(${t('venc.ech.gap')} ${fmt(r3(sum - totalN))})`}</p>
        </section>
      )}
      {msg && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{msg}</p>}
    </form>
  )
}

function PlanPanel({ id, onGone }: { id: number; onGone: () => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const { data: p, error, refetch } = useQuery({ queryKey: ['echeanciers', id], queryFn: () => api<PlanDetail>(`/api/echeanciers/${id}`) })
  const [msg, setMsg] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [confirm, setConfirm] = useState(false)
  const ask = useConfirm()
  const refresh = () => { qc.invalidateQueries({ queryKey: ['echeanciers'] }); qc.invalidateQueries({ queryKey: ['factures'] }); qc.invalidateQueries({ queryKey: ['encaissements'] }) }
  const run = async (fn: () => Promise<unknown>, after?: () => void) => { setMsg(''); try { await fn(); refresh(); if (after) after(); else void refetch() } catch (x) { setMsg(err(x)) } }
  const cash = useMutation({ mutationFn: (lid: number) => api(`/api/echeanciers/${id}/lignes/${lid}/encaisser`, { method: 'POST', body: {} }) })
  const cancel = useMutation({ mutationFn: () => api(`/api/echeanciers/${id}`, { method: 'DELETE' }) })
  if (error) return <QueryError error={error} onRetry={() => refetch()} />
  if (!p) return <p className="text-muted">{t('common.loading')}</p>
  const open = p.statut !== 'ANNULE'
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3"><span className="num text-lg font-semibold">{p.numero}</span><StatusBadge kind="venc" value={p.statut} /><span className="text-muted">{p.client_nom_live ?? p.client_nom}</span></div>
      <dl className="grid grid-cols-3 gap-3">
        {([['venc.ech.total', p.montant_total], ['venc.ech.collected', p.montant_encaisse], ['venc.ech.remaining', p.montant_restant]] as const).map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{t(k)}</dt><dd className="num font-medium">{fmt(v)}</dd></div>)}
      </dl>
      {msg && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{msg}</p>}
      <section>
        <h3 className="mb-2 font-semibold">{t('venc.ech.schedule')}</h3>
        <table className="stack-phone w-full text-sm">
          <thead><tr className="text-start text-muted"><th className="pb-1 font-medium">#</th><th className="pb-1 font-medium">{t('venc.dueDate')}</th><th className="pb-1 text-end font-medium">{t('venc.amount')}</th><th className="pb-1 ps-3 font-medium">{t('venc.ech.instrument')}</th><th className="pb-1 font-medium">{t('venc.enc.reference')}</th><th className="pb-1 font-medium">{t('venc.status')}</th><th /></tr></thead>
          <tbody>
            {p.lignes.map((l) => (
              <tr key={l.id} className="border-t border-line">
                <td className="py-1.5">{l.rang}</td><td className="num">{fmtDate(l.date_echeance)}</td><td className="num text-end">{fmt(l.montant)}</td>
                <td className="ps-3">{t(`venc.method.${l.instrument}`, { defaultValue: l.instrument })}</td><td className="num">{l.reference}</td>
                <td><StatusBadge kind="venc" value={l.statut} /></td>
                <td className="space-x-2 text-end">
                  {l.statut === 'PLANIFIE' && <button type="button" onClick={() => setEditing(l.id)} className="rounded-md border border-line px-2 py-1 hover:border-accent">{t('venc.ech.edit')}</button>}
                  {open && (l.statut === 'PLANIFIE' || l.statut === 'PLACE') && <button type="button" onClick={async () => { if (await ask({ title: t('venc.ech.cash'), message: t('venc.ech.cashAsk', { n: l.rang, amount: fmt(l.montant) }), confirmLabel: t('venc.ech.cash'), tone: 'primary' })) void run(() => cash.mutateAsync(l.id)) }} disabled={cash.isPending} aria-label={`${t('venc.ech.cash')} ${l.rang}`} className="rounded-md border border-line px-2 py-1 hover:border-accent disabled:opacity-60">{t('venc.ech.cash')}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {editing !== null && <LineEdit planId={id} line={p.lignes.find((l) => l.id === editing)!} onClose={() => setEditing(null)} onSaved={() => { refresh(); setEditing(null); refetch() }} />}
      <section>
        <h3 className="mb-2 font-semibold">{t('venc.ech.covered')}</h3>
        {p.factures.length === 0 ? <p className="text-muted">{t('venc.ech.noInvoices')}</p> : <ul>{p.factures.map((f) => <li key={f.facture_id} className="flex justify-between border-t border-line py-1.5"><span className="num">{f.numero}</span><span className="num">{fmt(f.reste)} / {fmt(f.montant_ttc)}</span></li>)}</ul>}
      </section>
      {open && (
        <section className="border-t border-line pt-5">
          {!confirm ? <button type="button" onClick={() => setConfirm(true)} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('venc.ech.cancel')}</button> : (
            <div className="space-y-3">
              <p className="font-medium">{t('venc.ech.cancelConfirm', { numero: p.numero })}</p>
              <div className="flex gap-3">
                <button type="button" onClick={() => run(() => cancel.mutateAsync(), onGone)} disabled={cancel.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('venc.ech.cancelOk')}</button>
                <button type="button" onClick={() => setConfirm(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

function LineEdit({ planId, line, onClose, onSaved }: { planId: number; line: PlanLigne & { id: number }; onClose: () => void; onSaved: () => void }) {
  const { t } = useT()
  const [date, setDate] = useState(line.date_echeance.slice(0, 10))
  const [montant, setMontant] = useState(String(line.montant))
  const [instrument, setInstrument] = useState(line.instrument)
  const [reference, setReference] = useState(line.reference ?? '')
  const [banque, setBanque] = useState(line.banque ?? '')
  const [msg, setMsg] = useState('')
  const options = METHODES.map((v) => ({ value: v, label: t(`venc.method.${v}`) }))
  const save = useMutation({ mutationFn: () => api(`/api/echeanciers/${planId}/lignes/${line.id}`, { method: 'PUT', body: { date_echeance: date, montant: r3(num(montant)), instrument, reference: reference.trim(), banque: banque.trim() } }) })
  async function go() {
    setMsg('')
    if (NEED_REF.includes(instrument) && !reference.trim()) return setMsg(t('venc.ech.needRef', { n: line.rang ?? '' }))
    try { await save.mutateAsync(); onSaved() } catch (x) { setMsg(err(x)) }
  }
  return (
    <section className="space-y-3 rounded-md border border-line p-4">
      <h3 className="font-semibold">{t('venc.ech.editLine')}</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('venc.dueDate')} htmlFor="el-date"><DateInput id="el-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.amount')} htmlFor="el-montant"><input id="el-montant" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.ech.instrument')} htmlFor="el-inst"><SmartSelect id="el-inst" options={options} value={instrument} onChange={(v) => setInstrument(v === null ? line.instrument : String(v))} /></Field>
        <Field label={t('venc.enc.reference')} htmlFor="el-ref"><input id="el-ref" value={reference} onChange={(e) => setReference(e.target.value)} className={inputCls} /></Field>
        <Field label={t('venc.bank')} htmlFor="el-banque"><input id="el-banque" value={banque} onChange={(e) => setBanque(e.target.value)} className={inputCls} /></Field>
      </div>
      {msg && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{msg}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={go} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('common.save')}</button>
        <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
      </div>
    </section>
  )
}
