import { useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../../auth/authContext'
import { DataTable, type Col } from '../../../components/data-table'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { useT } from '../../../i18n'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { money, fmtDate, dateLocale } from '../../../lib/format'
import { Link } from 'react-router-dom'

type Closure = { id: number; periode: string; statut: string; cloture_le?: string | null; rouvert_le?: string | null; motif_reouverture?: string | null; resultat_gestion?: number | null; chiffre_affaires_ht?: number | null }
type List = { clotures: Closure[]; periode_cloturee_au: string | null }
type Figures = {
  resultat: { chiffre_affaires_ht: number; ventes_ht: number; avoirs_ht: number; achats_ht: number; charges_ht: number; charges_par_categorie: { categorie: string; ht: number }[]; masse_salariale: number; dotations?: number; resultat_gestion: number; marge_ventes_stock: number }
  tva: { collectee: number; deductible: number; a_payer: number; credit: number; total_impots?: number | null } | null
  tresorerie: { comptes: { compte: string; type: string; solde: number }[]; total: number }
  encours: { creances_clients: number; dettes_fournisseurs: number }
}
type Preview = Figures & { periode: string; bloquants: string[]; alertes: string[]; cloture?: { statut: string; cloture_le?: string | null; rouvert_le?: string | null; motif_reouverture?: string | null }; chiffres_cloture?: Figures }

const pad = (n: number) => String(n).padStart(2, '0')
const periodOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
const lastDay = (p: string) => { const [y, m] = p.split('-').map(Number); return `${p}-${pad(new Date(y, m, 0).getDate())}` }
const monthLabel = (p: string, lang: string) => { const [y, m] = p.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(dateLocale(lang), { month: 'long', year: 'numeric' }) }
const day = (s?: string | null) => (s ?? '').slice(0, 10)

export function ClosingPage() {
  const { t, i18n } = useT()
  const lang = i18n.language
  const { session } = useAuth()
  const role = session?.role
  const canClose = role === 'ADMIN' || role === 'MANAGER'
  const isAdmin = role === 'ADMIN'
  const qc = useQueryClient()
  const [period, setPeriod] = useState(() => { const d = new Date(); return periodOf(new Date(d.getFullYear(), d.getMonth() - 1, 1)) })
  const list = useQuery({ queryKey: ['cloture'], queryFn: () => api<List>('/api/cloture') })
  const prev = useQuery({ queryKey: ['cloture', period], queryFn: () => api<Preview>(`/api/cloture/${period}`), enabled: /^\d{4}-\d{2}$/.test(period) })

  const [now] = useState(() => new Date())   // read once: the period list is built from the month the page opened in
  const options = useMemo(() => {
    const set = new Set<string>()
    for (let i = 0; i < 24; i++) set.add(periodOf(new Date(now.getFullYear(), now.getMonth() - i, 1)))
    for (const c of list.data?.clotures ?? []) set.add(c.periode)
    set.add(period)
    return [...set].sort().reverse().map((p) => ({ value: p, label: monthLabel(p, lang) }))
  }, [list.data, period, lang, now])

  const closures = list.data?.clotures ?? []
  const statusLabel = (v: string | number) => t(`status.clo.${v}`, { defaultValue: String(v) })
  const columns: Col<Closure>[] = [
    { id: 'periode', header: t('clo.colPeriod'), accessor: (c) => c.periode, cell: (c) => <span className="num font-medium">{c.periode}</span> },
    { id: 'statut', header: t('clo.colStatus'), accessor: (c) => c.statut, cell: (c) => <StatusBadge kind="clo" value={c.statut} /> },
    { id: 'ca', header: t('clo.colRevenue'), accessor: (c) => c.chiffre_affaires_ht ?? 0, cell: (c) => <span className="num">{c.chiffre_affaires_ht == null ? '' : money(c.chiffre_affaires_ht)}</span> },
    { id: 'res', header: t('clo.colResult'), accessor: (c) => c.resultat_gestion ?? 0, cell: (c) => <span className="num">{c.resultat_gestion == null ? '' : money(c.resultat_gestion)}</span> },
    { id: 'cl', header: t('clo.colClosedAt'), accessor: (c) => day(c.cloture_le), cell: (c) => <span className="num">{fmtDate(c.cloture_le)}</span> },
    { id: 'ro', header: t('clo.colReopenedAt'), accessor: (c) => day(c.rouvert_le), cell: (c) => <span className="num">{fmtDate(c.rouvert_le)}</span> },
    { id: 'mo', header: t('clo.colReason'), accessor: (c) => c.motif_reouverture },
  ]

  const status = prev.data?.cloture?.statut ?? closures.find((c) => c.periode === period)?.statut ?? 'OUVERTE'
  const closed = status === 'CLOTUREE'
  const laterClosed = closures.some((c) => c.statut === 'CLOTUREE' && c.periode > period)
  const figures: Figures | undefined = closed && prev.data?.chiffres_cloture ? prev.data.chiffres_cloture : prev.data
  const finished = lastDay(period) < isoToday()
  const onDone = () => { void qc.invalidateQueries({ queryKey: ['cloture'] }) }

  return (
    <div>
      <PageHeader title={t('clo.title')} subtitle={t('clo.subtitle')} />
      {list.error ? <QueryError error={list.error} onRetry={() => list.refetch()} /> : (
        <>
          <p className="mb-4 inline-block rounded-md bg-surface-2 px-3 py-1.5 text-sm">{list.data?.periode_cloturee_au ? t('clo.lock', { date: list.data.periode_cloturee_au }) : t('clo.noLock')}</p>
          <section className="mb-8">
            <h2 className="mb-2 font-semibold">{t('clo.history')}</h2>
            <DataTable id="clotures" rows={closures} columns={columns} getRowId={(c) => c.id} loading={list.isLoading} onRowClick={(c) => setPeriod(c.periode)} exportName="clotures"
              facets={[{ id: 'statut', label: t('clo.filterStatus'), accessor: (c) => c.statut, format: statusLabel }]} />
          </section>
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Field label={t('clo.period')} htmlFor="clo-period" className="w-64"><SmartSelect id="clo-period" options={options} value={period} loading={list.isLoading} onChange={(v) => v && setPeriod(String(v))} /></Field>
              <div className="flex items-center gap-3"><h2 className="text-lg font-semibold">{monthLabel(period, lang)}</h2><StatusBadge kind="clo" value={status} /></div>
            </div>
            {prev.error ? <QueryError error={prev.error} onRetry={() => prev.refetch()} /> : !prev.data ? <p className="text-muted">{t('clo.previewLoading')}</p> : (
              <>
                <Checks blocking={prev.data.bloquants} warnings={prev.data.alertes} />
                <Actions key={period} period={period} month={monthLabel(period, lang)} closed={closed} canClose={canClose} isAdmin={isAdmin} finished={finished} blocked={prev.data.bloquants.length > 0} laterClosed={laterClosed} info={prev.data.cloture} onDone={onDone} />
                {figures && <FiguresView f={figures} title={closed ? t('clo.stored') : t('clo.live')} />}
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}

/** Where each check is fixed (the server sends the sentence, so it is matched on its words). */
const FIXES: [RegExp, string][] = [
  [/facture\(s\) client/i, '/sales/invoices'], [/charge\(s\)/i, '/finance/expenses'], [/fiche(\(s\))? de paie/i, '/finance/payroll'],
  [/BL livr/i, '/sales/delivery'], [/bancaire|caisse/i, '/finance/accounts'], [/facture\(s\) fournisseur/i, '/purchasing/invoices'],
]
function Check({ text, tone }: { text: string; tone: string }) {
  const { t } = useT()
  const to = FIXES.find(([re]) => re.test(text))?.[1]
  return <li className={`flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-1.5 ${tone}`}><span>{text}</span>{to && <Link to={to} aria-label={`${t('clo.fix')} : ${text}`} className="font-semibold underline">{t('clo.fix')}</Link>}</li>
}

function Checks({ blocking, warnings }: { blocking: string[]; warnings: string[] }) {
  const { t } = useT()
  return (
    <section className="grid gap-4 md:grid-cols-2" aria-label={t('clo.checks')}>
      <div className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-2 font-semibold text-danger">{t('clo.blocking')}</h3>
        {blocking.length === 0 ? <p className="text-muted">{t('clo.blockingNone')}</p> : <ul className="space-y-1">{blocking.map((b) => <Check key={b} text={b} tone="bg-danger-bg text-danger" />)}</ul>}
      </div>
      <div className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-2 font-semibold text-warning">{t('clo.warnings')}</h3>
        {warnings.length === 0 ? <p className="text-muted">{t('clo.warningsNone')}</p> : <ul className="space-y-1">{warnings.map((b) => <Check key={b} text={b} tone="bg-warning-bg text-warning" />)}</ul>}
      </div>
    </section>
  )
}

function Actions({ period, month, closed, canClose, isAdmin, finished, blocked, laterClosed, info, onDone }: { period: string; month: string; closed: boolean; canClose: boolean; isAdmin: boolean; finished: boolean; blocked: boolean; laterClosed: boolean; info?: Preview['cloture']; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState<'' | 'close' | 'reopen'>('')
  const [force, setForce] = useState(false)
  const [reason, setReason] = useState('')
  const [reasonErr, setReasonErr] = useState('')
  const [err, setErr] = useState('')
  const closeM = useMutation({ mutationFn: () => api(`/api/cloture/${period}`, { method: 'POST', body: { forcer: force } }) })
  const reopenM = useMutation({ mutationFn: () => api(`/api/cloture/${period}/rouvrir`, { method: 'POST', body: { motif: reason.trim() } }) })
  const btn = 'rounded-md px-4 py-2 font-semibold disabled:opacity-60'
  async function run(m: { mutateAsync: () => Promise<unknown> }) { setErr(''); try { await m.mutateAsync(); setStep(''); onDone() } catch (x) { setErr((x as Error).message) } }
  function reopen() { if (reason.trim().length < 3) return setReasonErr(t('clo.reasonRequired')); setReasonErr(''); void run(reopenM) }
  const cancel = <button type="button" onClick={() => { setStep(''); setErr('') }} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('clo.cancel')}</button>
  const canForce = isAdmin && blocked
  let body: ReactNode = null
  if (step === 'close') body = (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <p className="font-medium">{t('clo.closeConfirm', { month, period })}</p>
      {canForce && <label className="flex items-start gap-2"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-1" /><span>{t('clo.force')}<span className="block text-sm text-muted">{t('clo.forceHint')}</span></span></label>}
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <div className="flex gap-2"><button type="button" onClick={() => run(closeM)} disabled={closeM.isPending || (blocked && !force)} className={`${btn} bg-accent text-on-accent hover:bg-accent-hover`}>{t('clo.closeOk', { period })}</button>{cancel}</div>
    </div>
  )
  else if (step === 'reopen') body = (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <p className="font-medium">{t('clo.reopenConfirm', { month, period })}</p>
      <Field label={t('clo.reopenReason')} htmlFor="clo-reason"><input id="clo-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />{reasonErr && <p className="mt-1 text-sm text-danger">{reasonErr}</p>}</Field>
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <div className="flex gap-2"><button type="button" onClick={reopen} disabled={reopenM.isPending} className={`${btn} bg-danger text-on-accent`}>{t('clo.reopenOk')}</button>{cancel}</div>
    </div>
  )
  return (
    <div className="space-y-2">
      {info?.cloture_le && closed && <p className="text-muted">{t('clo.closedInfo', { date: fmtDate(info.cloture_le) })}</p>}
      {info?.rouvert_le && !closed && <p className="text-muted">{t('clo.colReopenedAt')} {fmtDate(info.rouvert_le)} : {info.motif_reouverture}</p>}
      {step === '' && canClose && !closed && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => { setForce(false); setErr(''); setStep('close') }} disabled={!finished || (blocked && !isAdmin)} className={`${btn} bg-accent text-on-accent hover:bg-accent-hover`}>{t('clo.close')}</button>
          {!finished ? <span className="text-muted">{t('clo.notFinished')}</span> : blocked && !isAdmin ? <span className="text-muted">{t('clo.blockedHint')}</span> : null}
        </div>
      )}
      {step === '' && isAdmin && closed && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => { setErr(''); setReason(''); setStep('reopen') }} disabled={laterClosed} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg disabled:opacity-60">{t('clo.reopen')}</button>
          {laterClosed && <span className="text-muted">{t('clo.reopenLater')}</span>}
        </div>
      )}
      {body}
    </div>
  )
}

const Row = ({ label, value, strong, hint }: { label: string; value: number; strong?: boolean; hint?: string }) => (
  <div className={`flex justify-between gap-3 border-t border-line py-1.5 first:border-t-0 ${strong ? 'font-semibold' : ''}`}><span>{label}{hint && <span className="ms-2 text-sm font-normal text-muted">{hint}</span>}</span><span className="num">{money(value)}</span></div>
)

function FiguresView({ f, title }: { f: Figures; title: string }) {
  const { t } = useT()
  const r = f.resultat
  const card = 'rounded-xl border border-line bg-surface p-4'
  return (
    <section className="space-y-4">
      <h3 className="font-semibold">{title}</h3>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={card}>
          <h4 className="mb-2 font-semibold">{t('clo.preview')}</h4>
          <Row label={t('clo.sales')} value={r.ventes_ht} /><Row label={t('clo.credits')} value={-r.avoirs_ht} />
          <Row label={t('clo.revenue')} value={r.chiffre_affaires_ht} strong />
          <Row label={t('clo.purchases')} value={-r.achats_ht} />
          <Row label={t('clo.charges')} value={-r.charges_ht} />
          {r.charges_par_categorie.map((c) => <div key={c.categorie} className="flex justify-between gap-3 ps-4 text-sm text-muted"><span>{c.categorie}</span><span className="num">{money(c.ht)}</span></div>)}
          <Row label={t('clo.payroll')} value={-r.masse_salariale} hint={t('clo.payrollNote')} />
          {r.dotations ? <Row label={t('clo.depreciation')} value={-r.dotations} /> : null}
          <Row label={t('clo.mgmtResult')} value={r.resultat_gestion} strong hint={t('clo.resultNote')} />
          <Row label={t('clo.stockMargin')} value={r.marge_ventes_stock} />
        </div>
        <div className="space-y-4">
          <div className={card}>
            <h4 className="mb-2 font-semibold">{t('clo.vat')}</h4>
            {f.tva ? <><Row label={t('clo.vatCollected')} value={f.tva.collectee} /><Row label={t('clo.vatDeductible')} value={f.tva.deductible} /><Row label={t('clo.vatDue')} value={f.tva.a_payer} strong /><Row label={t('clo.vatCredit')} value={f.tva.credit} />{f.tva.total_impots != null && <Row label={t('clo.taxesTotal')} value={f.tva.total_impots} />}</> : <p className="text-muted">{t('clo.vatNone')}</p>}
          </div>
          <div className={card}>
            <h4 className="mb-2 font-semibold">{t('clo.treasury')}</h4>
            {f.tresorerie.comptes.map((c) => <Row key={c.compte} label={c.compte} value={c.solde} />)}
            <Row label={t('clo.treasuryTotal')} value={f.tresorerie.total} strong />
          </div>
          <div className={card}>
            <h4 className="mb-2 font-semibold">{t('clo.outstanding')}</h4>
            <Row label={t('clo.receivables')} value={f.encours.creances_clients} /><Row label={t('clo.payables')} value={f.encours.dettes_fournisseurs} />
          </div>
        </div>
      </div>
    </section>
  )
}
