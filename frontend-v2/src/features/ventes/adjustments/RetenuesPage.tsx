import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { parseNumber } from '../../../components/line-grid/gridLogic'
import { money, fmtDate } from '../../../lib/format'
import { amountOk, certYears, certificatsAttendus, certificatsParMois, r3 } from './adjustLogic'
import { SmartSelect } from '../../../components/smart-select'
import { useRetenues, useUpdateRetenue, type CertBody, type Retenue } from './adjustApi'
import { NewRetenueDrawer } from './NewDrawers'
import { Alert, CancelBox, Dl, addBtn, primary } from './parts'
import { FINANCE, hasRole } from './roles'
import { DateInput } from '../../../components/DateInput'
import { isoToday } from '../../../lib/dates'

export function RetenuesPage() {
  const { t, i18n } = useT()
  const { data, isLoading, error, refetch } = useRetenues()
  const [creating, setCreating] = useState(false)
  const [cur, setCur] = useState<Retenue | null>(null)
  const [msg, setMsg] = useState('')
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  const st = (v: string | number) => t(`status.vadj.${v}`, { defaultValue: String(v) })
  const canWrite = hasRole(FINANCE)
  const columns: Col<Retenue>[] = [
    { id: 'facture', header: t('vadj.invoice'), accessor: (r) => r.facture_numero, cell: (r) => <span className="num font-medium">{r.facture_numero}</span> },
    { id: 'date', header: t('vadj.date'), accessor: (r) => (r.date_facture ?? '').slice(0, 10) },
    { id: 'client', header: t('vadj.client'), accessor: (r) => r.client_nom },
    { id: 'base', header: t('vadj.ret.base'), numeric: true, accessor: (r) => Number(r.base), cell: (r) => fmt(r.base) },
    { id: 'taux', header: t('vadj.ret.rate'), numeric: true, accessor: (r) => Number(r.taux), cell: (r) => `${Number(r.taux)} %` },
    { id: 'montant', header: t('vadj.ret.amount'), numeric: true, accessor: (r) => Number(r.montant), cell: (r) => <span className="font-semibold">{fmt(r.montant)}</span> },
    { id: 'cert', header: t('vadj.ret.certificate'), accessor: (r) => r.numero_certificat, cell: (r) => (r.numero_certificat ? <span>{r.numero_certificat} <span className="text-muted">{fmtDate(r.date_certificat)}</span></span> : '—') },
    { id: 'statut', header: t('vadj.status'), accessor: (r) => r.statut, cell: (r) => <StatusBadge kind="vadj" value={r.statut} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.withholdings')} actions={canWrite ? <button type="button" onClick={() => { setMsg(''); setCreating(true) }} className={addBtn}><Plus size={16} aria-hidden />{t('vadj.ret.new')}</button> : undefined} />
      {msg && <p role="status" className="mb-3 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {!error && data && <CertSummary rows={data} />}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="vadj-retenues" rows={data ?? []} columns={columns} getRowId={(r) => r.id} loading={isLoading} onRowClick={setCur} exportName="retenues"
          facets={[{ id: 'statut', label: t('vadj.status'), accessor: (r) => r.statut, format: st }, { id: 'client', label: t('vadj.client'), accessor: (r) => r.client_nom }, { id: 'mois', label: t('vadj.ret.certMonth'), accessor: (r) => (r.statut === 'RECU' && r.date_certificat ? r.date_certificat.slice(0, 7) : null) }]} />
      )}
      <NewRetenueDrawer open={creating} onOpenChange={setCreating} onCreated={setMsg} />
      <RetenueDrawer row={cur} onClose={() => setCur(null)} canWrite={canWrite} />
    </div>
  )
}

/** Certificates received per month of the chosen year: the withholding SOFEM imputes on its own tax return. */
function CertSummary({ rows }: { rows: Retenue[] }) {
  const { t, i18n } = useT()
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const years = useMemo(() => certYears(rows), [rows])
  const [pick, setPick] = useState<number | null>(null)
  const year = pick ?? years[0] ?? Number(isoToday().slice(0, 4))
  const sum = useMemo(() => certificatsParMois(rows, year), [rows, year])
  const wait = useMemo(() => certificatsAttendus(rows), [rows])
  const monthName = (m: number) => new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-GB' : 'fr-FR', { month: 'long' }).format(new Date(year, m - 1, 1))
  return (
    <section aria-labelledby="ret-cert-sum" className="mb-5 rounded-lg border border-line p-4">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="ret-cert-sum" className="font-semibold">{t('vadj.ret.sumTitle')}</h2>
          <p className="text-sm text-muted">{t('vadj.ret.sumHint')}</p>
        </div>
        <div className="w-32"><label htmlFor="ret-year" className="mb-1 block text-sm text-muted">{t('vadj.ret.year')}</label>
          <SmartSelect id="ret-year" options={(years.length ? years : [year]).map((y) => ({ value: y, label: String(y) }))} value={year} onChange={(v) => setPick(v === null ? null : Number(v))} /></div>
      </div>
      {sum.mois.length === 0 ? <p className="text-sm text-muted">{t('vadj.ret.sumEmpty', { year })}</p> : (
        <table className="stack-phone w-full text-left text-sm">
          <thead><tr className="text-muted"><th className="pb-1 font-medium">{t('vadj.ret.month')}</th><th className="pb-1 text-right font-medium">{t('vadj.ret.nbCert')}</th><th className="pb-1 text-right font-medium">{t('vadj.ret.amount')}</th></tr></thead>
          <tbody>
            {sum.mois.map((m) => <tr key={m.mois} className="border-t border-line"><td className="py-1.5 capitalize">{monthName(m.mois)}</td><td className="num py-1.5 text-right">{m.nb}</td><td className="num py-1.5 text-right">{fmt(m.montant)}</td></tr>)}
            <tr className="border-t-2 border-line font-semibold"><td className="py-1.5">{t('vadj.ret.total', { year })}</td><td className="num py-1.5 text-right">{sum.nb}</td><td className="num py-1.5 text-right">{fmt(sum.montant)}</td></tr>
          </tbody>
        </table>
      )}
      {wait.nb > 0 && <p className="mt-3 text-sm text-warning">{t('vadj.ret.waiting', { count: wait.nb, amount: fmt(wait.montant) })}</p>}
    </section>
  )
}

export function RetenueDrawer({ row, onClose, canWrite }: { row: Retenue | null; onClose: () => void; canWrite: boolean }) {
  const { t, i18n } = useT()
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  return (
    <Drawer open={row != null} onOpenChange={(o) => { if (!o) onClose() }} title={row ? t('vadj.ret.title', { numero: row.facture_numero }) : ''} width="max-w-xl">
      {row && (
        <div className="space-y-6">
          <Dl rows={[[t('vadj.client'), row.client_nom], [t('vadj.ret.base'), fmt(row.base)], [t('vadj.ret.rate'), `${Number(row.taux)} %`], [t('vadj.ret.amount'), fmt(row.montant)], [t('vadj.status'), <StatusBadge key="s" kind="vadj" value={row.statut} />], [t('vadj.notes'), row.notes]]} />
          {row.statut !== 'ANNULE' && canWrite && <CertForm key={row.id} row={row} onDone={onClose} />}
          {row.statut !== 'ANNULE' && canWrite && <CancelBox path={`/api/retenues/${row.id}/annuler`} what={t('vadj.ret.what', { numero: row.facture_numero })} label={t('vadj.ret.cancel')} onDone={onClose} />}
        </div>
      )}
    </Drawer>
  )
}

function CertForm({ row, onDone }: { row: Retenue; onDone: () => void }) {
  const { t } = useT()
  const upd = useUpdateRetenue(row.id)
  const [cert, setCert] = useState(row.numero_certificat ?? '')
  const [date, setDate] = useState((row.date_certificat ?? '').slice(0, 10))
  const [montant, setMontant] = useState(String(Number(row.montant)))
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const m = r3(parseNumber(montant) ?? 0)
    if (!amountOk(m, Infinity)) return setErr(t('vadj.ret.badAmountShort'))
    const body: CertBody = { montant: m }
    if (cert.trim()) { body.numero_certificat = cert.trim(); if (date) body.date_certificat = date }
    if (notes.trim()) body.notes = notes.trim()
    try { await upd.mutateAsync(body); onDone() } catch (x) { setErr((x as Error).message) }
  }
  return (
    <form onSubmit={save} className="space-y-4 border-t border-line pt-5" noValidate>
      <h3 className="font-semibold">{row.statut === 'ATTENDU' ? t('vadj.ret.recordCert') : t('vadj.ret.editCert')}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('vadj.ret.certificate')} htmlFor="rc-cert"><input id="rc-cert" value={cert} onChange={(e) => setCert(e.target.value)} className={inputCls} /></Field>
        <Field label={t('vadj.ret.certDate')} htmlFor="rc-date"><DateInput id="rc-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
        <Field label={t('vadj.ret.amount')} htmlFor="rc-montant"><input id="rc-montant" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} className={`${inputCls} num`} /></Field>
        <Field label={t('vadj.notes')} htmlFor="rc-notes"><input id="rc-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
      </div>
      {err && <Alert>{err}</Alert>}
      <button type="submit" disabled={upd.isPending} className={primary}>{upd.isPending ? t('common.saving') : t('common.save')}</button>
    </form>
  )
}
