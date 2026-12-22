import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { api } from '../../lib/api'
import { useMateriaux } from '../../lib/queries'

type Row = { id: number; code: string; nom: string; unite: string; stock_minimum: number; on_hand: number; reserved: number; incoming: number; available: number; projected: number }
type Check = { can_promise_now: boolean; can_promise_projected: boolean; shortfall: number }
const situation = (r: Row) => (Number(r.projected) < 0 ? 'OUT' : Number(r.available) < 0 ? 'SHORT' : Number(r.stock_minimum) > 0 && Number(r.available) < Number(r.stock_minimum) ? 'LOW' : 'OK')
const TONE: Record<string, string> = { OK: 'bg-success-bg text-success', SHORT: 'bg-warning-bg text-warning', LOW: 'bg-warning-bg text-warning', OUT: 'bg-danger-bg text-danger' }

export function AvailabilityPage() {
  const { t } = useT()
  const [only, setOnly] = useState(false)
  const [sit, setSit] = useState<string | null>(null)
  const { data, error, refetch, isLoading } = useQuery({ queryKey: ['atp', only], queryFn: () => api<Row[]>(`/api/atp/overview${only ? '?only_constrained=true' : ''}`) })
  const { data: mats = [], isLoading: matsLoading } = useMateriaux()
  const [item, setItem] = useState<number | null>(null)
  const [qty, setQty] = useState('')
  const [res, setRes] = useState<Check | null>(null)
  const [err, setErr] = useState('')
  const rows = useMemo(() => (data ?? []).filter((r) => !sit || situation(r) === sit), [data, sit])
  const sitOptions = ['OK', 'LOW', 'SHORT', 'OUT'].map((v) => ({ value: v, label: t(`atp.status.${v}`) }))
  const matOptions = mats.map((m) => ({ value: m.id, label: m.code ? `${m.code} · ${m.nom}` : m.nom }))
  const columns: Col<Row>[] = [
    { id: 'code', header: t('mat.code'), accessor: (r) => r.code },
    { id: 'nom', header: t('atp.item'), accessor: (r) => r.nom, cell: (r) => <span className="font-medium">{r.nom}</span> },
    { id: 'on', header: t('atp.onHand'), numeric: true, accessor: (r) => Number(r.on_hand) },
    { id: 'res', header: t('atp.reserved'), numeric: true, accessor: (r) => Number(r.reserved) },
    { id: 'av', header: t('atp.available'), numeric: true, accessor: (r) => Number(r.available) },
    { id: 'in', header: t('atp.incoming'), numeric: true, accessor: (r) => Number(r.incoming) },
    { id: 'pr', header: t('atp.projected'), numeric: true, accessor: (r) => Number(r.projected) },
    { id: 'min', header: t('atp.min'), numeric: true, accessor: (r) => Number(r.stock_minimum) },
    { id: 'sit', header: t('atp.status'), accessor: (r) => situation(r), cell: (r) => <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[situation(r)]}`}>{t(`atp.status.${situation(r)}`)}</span> },
  ]
  async function check() {
    setErr(''); setRes(null)
    const q = parseNumber(qty)
    if (item === null || q === undefined || q <= 0) return setErr(t('wh.needQty'))
    try { setRes(await api<Check>(`/api/atp/check?materiau_id=${item}&quantity=${q}`)) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.availability')} />
      <section aria-label={t('atp.checkTitle')} className="rounded-xl border border-line bg-surface p-4">
        <h2 className="mb-3 font-semibold">{t('atp.checkTitle')}</h2>
        <div className="grid items-end gap-4 sm:grid-cols-[2fr_1fr_auto]">
          <Field label={t('atp.checkItem')} htmlFor="atp-item"><SmartSelect id="atp-item" options={matOptions} value={item} loading={matsLoading} onChange={(v) => { setItem(v === null ? null : Number(v)); setRes(null) }} /></Field>
          <Field label={t('atp.checkQty')} htmlFor="atp-qty"><input id="atp-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} num`} /></Field>
          <button type="button" onClick={check} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('atp.check')}</button>
        </div>
        {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
        {res && (
          <div role="status" className={`mt-3 rounded-md px-3 py-2 ${res.can_promise_now ? 'bg-success-bg text-success' : res.can_promise_projected ? 'bg-warning-bg text-warning' : 'bg-danger-bg text-danger'}`}>
            <p className="font-medium">{res.can_promise_now ? t('atp.canNow') : res.can_promise_projected ? t('atp.canLater') : t('atp.cannot')}</p>
            {!res.can_promise_now && Number(res.shortfall) > 0 && <p>{t('atp.shortfall', { qty: res.shortfall })}</p>}
          </div>
        )}
      </section>
      <div className="flex flex-wrap items-center gap-4">
        <div className="w-64"><SmartSelect ariaLabel={t('atp.filterStatus')} options={sitOptions} value={sit} clearable placeholder={t('atp.filterStatus')} onChange={(v) => setSit(v === null ? null : String(v))} /></div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />{t('atp.onlyConstrained')}</label>
      </div>
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : <DataTable id="atp" rows={rows} columns={columns} getRowId={(r) => r.id} loading={isLoading} exportName="disponibilite" />}
    </div>
  )
}
