import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileDown } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { previewPdf } from '../../../lib/pdfViewer'
import { money, fmtDate, fmtNum } from '../../../lib/format'
import { r3, roleOf, useOpenInvoices, type Avoir, type AvoirDetail } from './paymentsApi'

const CHIEF = ['ADMIN', 'MANAGER']

export function AvoirsPage() {
  const { t, i18n } = useT()
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['avoirs'], queryFn: () => api<Avoir[]>('/api/avoirs') })
  const [cur, setCur] = useState<Avoir | null>(null)
  const columns: Col<Avoir>[] = [
    { id: 'numero', header: t('venc.av.number'), accessor: (a) => a.numero, cell: (a) => <span className="num font-medium">{a.numero}</span> },
    { id: 'date', header: t('venc.date'), accessor: (a) => a.date_avoir.slice(0, 10) },
    { id: 'client', header: t('venc.client'), accessor: (a) => a.client_nom },
    { id: 'facture', header: t('venc.av.invoice'), accessor: (a) => a.facture_numero },
    { id: 'motif', header: t('venc.av.reason'), accessor: (a) => a.motif },
    { id: 'ttc', header: t('venc.av.ttc'), numeric: true, accessor: (a) => a.montant_ttc, cell: (a) => <span className="num">{fmt(a.montant_ttc)}</span> },
    { id: 'dispo', header: t('venc.av.available'), numeric: true, accessor: (a) => a.disponible, cell: (a) => <span className="num">{fmt(a.disponible)}</span> },
    { id: 'statut', header: t('venc.status'), accessor: (a) => a.statut, cell: (a) => <StatusBadge kind="venc" value={a.statut} /> },
  ]
  const statusLabel = (v: string | number) => t(`status.venc.${v}`, { defaultValue: String(v) })
  return (
    <div>
      <PageHeader title={t('nav.i.creditNotes')} subtitle={t('venc.av.subtitle')} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="venc-avoirs" rows={data ?? []} columns={columns} getRowId={(a) => a.id} loading={isLoading} onRowClick={setCur} exportName="avoirs"
          facets={[{ id: 'statut', label: t('venc.status'), accessor: (a) => a.statut, format: statusLabel }, { id: 'client', label: t('venc.client'), accessor: (a) => a.client_nom }]} />
      )}
      <Drawer open={!!cur} onOpenChange={(o) => !o && setCur(null)} title={cur ? cur.numero : ''} width="max-w-2xl">
        {cur && <AvoirPanel avoir={cur} onClosed={() => setCur(null)} />}
      </Drawer>
    </div>
  )
}

function AvoirPanel({ avoir, onClosed }: { avoir: Avoir; onClosed: () => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const detail = useQuery({ queryKey: ['avoirs', avoir.id], queryFn: () => api<AvoirDetail>(`/api/avoirs/${avoir.id}`) })
  const a = detail.data ?? avoir
  const refresh = () => { qc.invalidateQueries({ queryKey: ['avoirs'] }); qc.invalidateQueries({ queryKey: ['factures'] }) }
  const canCancel = CHIEF.includes(roleOf()) && a.statut === 'VALIDE'
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge kind="venc" value={a.statut} />
        <span className="text-muted">{a.client_nom}</span>
        <Link to={`/sales/invoices/${a.facture_id}`} className="text-accent hover:underline">{t('venc.av.invoice')} {a.facture_numero}</Link>
        <button type="button" onClick={() => previewPdf(`/api/avoirs/${a.id}/pdf`, { title: a.numero }).catch((x: Error) => alert(x.message))} className="ml-auto inline-flex items-center gap-2 rounded-md border border-line px-3 py-1.5 hover:border-accent"><FileDown size={16} aria-hidden />{t('venc.pdf')}</button>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {([['venc.date', fmtDate(a.date_avoir)], ['venc.av.ttc', fmt(a.montant_ttc)], ['venc.av.allocated', fmt(a.montant_affecte)], ['venc.av.refunded', fmt(a.montant_rembourse)], ['venc.av.available', fmt(a.disponible)]] as const).map(([k, v]) => (
          <div key={k}><dt className="text-sm text-muted">{t(k)}</dt><dd className="num font-medium">{v}</dd></div>
        ))}
      </dl>
      {a.motif && <p><span className="text-muted">{t('venc.av.reason')} : </span>{a.motif}</p>}
      {a.statut === 'ANNULE' && a.annule_motif && <p className="rounded-md bg-danger-bg px-3 py-2 text-danger">{t('venc.av.cancelledReason')} : {a.annule_motif}</p>}
      {detail.error && <QueryError error={detail.error} onRetry={() => detail.refetch()} />}
      {detail.data && (
        <>
          <section>
            <h3 className="mb-2 font-semibold">{t('venc.av.lines')}</h3>
            <table className="stack-phone w-full text-sm">
              <thead><tr className="text-left text-muted"><th className="pb-1 font-medium">{t('venc.designation')}</th><th className="pb-1 text-right font-medium">{t('venc.qty')}</th><th className="pb-1 text-right font-medium">{t('venc.av.ttc')}</th></tr></thead>
              <tbody>{detail.data.lignes.map((l) => <tr key={l.id} className="border-t border-line"><td className="py-1.5">{l.designation}</td><td className="num py-1.5 text-right">{fmtNum(l.quantite)}</td><td className="num py-1.5 text-right">{fmt(l.montant_ttc)}</td></tr>)}</tbody>
            </table>
          </section>
          <section>
            <h3 className="mb-2 font-semibold">{t('venc.av.allocations')}</h3>
            {detail.data.affectations.length === 0 ? <p className="text-muted">{t('venc.av.noAllocations')}</p> : (
              <ul>{detail.data.affectations.map((x) => <li key={x.id} className="flex justify-between border-t border-line py-1.5"><span className="num">{x.facture_numero}</span><span className="num">{fmt(x.montant)}</span></li>)}</ul>
            )}
          </section>
        </>
      )}
      {a.statut === 'VALIDE' && a.disponible > 0.0005 && <AllocatePanel avoir={a} onDone={() => { refresh(); detail.refetch() }} />}
      {canCancel && <CancelPanel avoir={a} onDone={() => { refresh(); onClosed() }} />}
    </div>
  )
}

function AllocatePanel({ avoir, onDone }: { avoir: Avoir; onDone: () => void }) {
  const { t, i18n } = useT()
  const inv = useOpenInvoices(avoir.client_id ?? null)
  const [fid, setFid] = useState<number | null>(null)
  const [amount, setAmount] = useState('')
  const [err, setErr] = useState('')
  const options = useMemo(() => (inv.data?.factures ?? []).map((f) => ({ value: f.id, label: `${f.numero} — ${money(f.reste, 'TND', i18n.language)}` })), [inv.data, i18n.language])
  const run = useMutation({
    mutationFn: () => api(`/api/avoirs/${avoir.id}/affecter`, { method: 'POST', body: { facture_id: fid, ...(amount.trim() ? { montant: r3(Number(amount.replace(',', '.'))) } : {}) } }),
  })
  async function submit() {
    setErr('')
    if (!fid) return setErr(t('venc.pickInvoice'))
    try { await run.mutateAsync(); setFid(null); setAmount(''); onDone() } catch (e) { setErr((e as Error).message) }
  }
  return (
    <section className="space-y-3 border-t border-line pt-5">
      <h3 className="font-semibold">{t('venc.av.allocate')}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('venc.av.targetInvoice')} htmlFor="av-fac"><SmartSelect id="av-fac" options={options} value={fid} loading={inv.isLoading} clearable onChange={(v) => setFid(v === null ? null : Number(v))} /></Field>
        <Field label={t('venc.av.amountOpt')} htmlFor="av-amt"><input id="av-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} placeholder={money(avoir.disponible, 'TND', i18n.language)} /></Field>
      </div>
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <button type="button" onClick={submit} disabled={run.isPending} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent disabled:opacity-60">{t('venc.av.allocateOk')}</button>
    </section>
  )
}

function CancelPanel({ avoir, onDone }: { avoir: Avoir; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [motif, setMotif] = useState('')
  const [err, setErr] = useState('')
  const run = useMutation({ mutationFn: () => api(`/api/avoirs/${avoir.id}/annuler`, { method: 'POST', body: { motif: motif.trim() } }) })
  async function go() {
    setErr('')
    if (motif.trim().length < 3) return setErr(t('venc.av.needMotif'))
    try { await run.mutateAsync(); onDone() } catch (e) { setErr((e as Error).message) }
  }
  return (
    <section className="border-t border-line pt-5">
      {!step ? <button type="button" onClick={() => setStep(true)} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('venc.av.cancel')}</button> : (
        <div className="space-y-3">
          <p className="font-medium">{t('venc.av.cancelConfirm', { numero: avoir.numero })}</p>
          <Field label={t('venc.av.cancelMotif')} htmlFor="av-motif"><input id="av-motif" value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} /></Field>
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={go} disabled={run.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('venc.av.cancelOk')}</button>
            <button type="button" onClick={() => setStep(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
          </div>
        </div>
      )}
    </section>
  )
}
