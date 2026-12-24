import { useMonth } from './useMonth'
import { Flash } from '../../../components/Flash'
import { useMemo, useState } from 'react'
import { Ban, Check, FileText, Printer, Wallet } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Field, inputCls } from '../../../components/Field'
import { LineGrid, type GridCol } from '../../../components/line-grid/LineGrid'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api, ApiError, downloadFile } from '../../../lib/api'
import { previewPdf } from '../../../lib/pdfViewer'
import { isoToday } from '../../../lib/dates'
import { money, fmtDate } from '../../../lib/format'
import { LANGS, MODES, accountOptions, isChief, useComptes, type Salaire, type SalairesResp } from './api'
import { alertCls, btn, btnPrimary, CancelPanel, Panel } from './Panels'
import { computeSlip, toM, type SlipInput, type SlipParams } from './payrollMath'
import { DateInput } from '../../../components/DateInput'

const FIELDS = ['salaire_base', 'hs_heures', 'heures_sup', 'primes', 'indemnites', 'absences', 'irpp', 'autres_retenues', 'avances'] as const
type Key = (typeof FIELDS)[number]
type Edit = Partial<Record<Key, number | undefined>>
type Act = { kind: 'validate' | 'pay' | 'cancel'; ids: number[] }
const iconBtn = 'rounded p-1.5 text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40'

export function SalairesTab({ onTransfer }: { onTransfer?: () => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const chief = isChief()
  const [periode, setPeriode] = useMonth()
  const [edits, setEdits] = useState<Record<number, Edit>>({})
  const [act, setAct] = useState<Act | null>(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  // review R0.1: a payment refused because the payment date's tax parameters change the withholding
  const [recalc, setRecalc] = useState<{ date: string; fiches: { id: number; numero: string }[] } | null>(null)
  const [lang, setLang] = useState<string>('FR')
  const [printing, setPrinting] = useState(false)
  const [pick, setPick] = useState<Record<number, boolean>>({})
  const [ordre, setOrdre] = useState('matricule')
  const [pay, setPay] = useState<{ mode: string | null; compte: number | null; date: string; ref: string }>({ mode: null, compte: null, date: isoToday(), ref: '' })
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['paie', 'salaires', periode], queryFn: () => api<SalairesResp>('/api/paie/salaires', { params: { periode } }) })
  const comptes = useComptes()
  const $ = (n: number) => money(n, 'TND', i18n.language)
  // every rate comes from the slip's parameter set (Finance › Paramètres financiers), as the server computes it
  const taux = data?.taux
  /** IRPP computed from the scale unless the slip's IRPP was typed (kept or being edited). */
  const isManual = (s: Salaire) => !taux?.irpp_auto || !!s.irpp_manuel || (edits[s.id]?.irpp !== undefined)
  const params = (s: Salaire): SlipParams => (s.parametres ?? taux?.parametres ?? {}) as SlipParams
  const rows = data?.salaires ?? []
  const drafts = rows.filter((s) => s.statut === 'BROUILLON')
  const others = rows.filter((s) => s.statut !== 'BROUILLON')
  const valides = rows.filter((s) => s.statut === 'VALIDE')
  const dirty = Object.keys(edits).length > 0
  const refresh = () => qc.invalidateQueries({ queryKey: ['paie'] })

  const val = (s: Salaire, k: Key) => (edits[s.id] && k in edits[s.id] ? edits[s.id][k] : s[k])
  const input = (s: Salaire): SlipInput => ({
    ...(Object.fromEntries(FIELDS.map((k) => [k, Number(val(s, k)) || 0])) as unknown as SlipInput), css: Number(s.css) || 0,
    irpp_manuel: isManual(s), taux_horaire: Number(s.taux_horaire) || 0, hs_majoration: Number(s.hs_majoration) || 0,
  })
  const calc = (s: Salaire) => computeSlip(input(s), params(s), { chef_famille: !!s.chef_famille, nb_enfants: s.nb_enfants ?? 0 })
  const advanceTooHigh = (s: Salaire) => toM(input(s).avances) > toM(s.avances_disponibles)
  const blocked = drafts.some((s) => edits[s.id] && (!calc(s).ok || advanceTooHigh(s)))

  const setCell = (i: number, col: string, v: unknown) => {
    const s = drafts[i]
    setNote('')
    setEdits((e) => ({ ...e, [s.id]: { ...e[s.id], [col]: v === '' || v === null || v === undefined ? undefined : Number(v) } }))
  }

  async function attempt(fn: () => Promise<void>) {
    setErr(''); setNote(''); setBusy(true)
    try { await fn() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  const post = (url: string, body: unknown) => api<any>(url, { method: 'POST', body })
  const done = async (msg: string) => { setNote(msg); setAct(null); await refresh() }

  const onPrepare = () => attempt(async () => {
    const r = await post('/api/paie/salaires/preparer', { periode }); setEdits({})
    await done([t('pay.prepared', { n: r.preparees }), ...((r.alertes as string[] | undefined) ?? [])].join(' — '))
  })
  const onSave = () => attempt(async () => {
    for (const s of drafts) {
      if (!edits[s.id]) continue
      const i = input(s)
      const body: Record<string, unknown> = { salaire_base: i.salaire_base, hs_heures: i.hs_heures ?? 0, heures_sup: i.heures_sup, primes: i.primes, indemnites: i.indemnites, absences: i.absences, autres_retenues: i.autres_retenues, avances: i.avances }
      if (edits[s.id]?.irpp !== undefined || !taux?.irpp_auto) { body.irpp = i.irpp; body.irpp_manuel = true }
      await api(`/api/paie/salaires/${s.id}`, { method: 'PUT', body })
      setEdits((e) => { const rest = { ...e }; delete rest[s.id]; return rest })
    }
    await done(t('pay.saved'))
  })
  const onValidate = () => attempt(async () => {
    const r = await post('/api/paie/salaires/valider', { ids: act!.ids })
    const recalc = (r.recalculees as string[] | undefined) ?? []
    await done(t('pay.validated', { n: r.validees }) + (recalc.length ? ` — ${t('pay.recalculated', { list: recalc.join(', ') })}` : ''))
  })
  const onPay = () => attempt(async () => {
    const body: Record<string, unknown> = { ids: act!.ids }
    if (pay.mode) body.mode = pay.mode
    if (pay.compte) body.compte_id = pay.compte
    if (pay.date) body.date_paiement = pay.date
    if (pay.ref.trim()) body.reference = pay.ref.trim()
    setRecalc(null)
    try {
      const r = await post('/api/paie/salaires/payer', body)
      const al = (r.alertes as string[] | undefined) ?? []
      await done(t('pay.paid', { n: r.payes, total: $(r.total) }) + (al.length ? ` — ${al.join(' · ')}` : ''))
    } catch (x) {
      const d = (x as ApiError).body as { detail?: { code?: string; date_paiement?: string; fiches?: { id: number; numero: string }[] } } | undefined
      if (x instanceof ApiError && d?.detail?.code === 'RECALCUL_REQUIS') setRecalc({ date: d.detail.date_paiement ?? pay.date, fiches: d.detail.fiches ?? [] })
      throw x
    }
  })
  const onRecalc = () => attempt(async () => {
    for (const f of recalc!.fiches) await post(`/api/paie/salaires/${f.id}/recalculer`, { date_paiement: recalc!.date })
    const n = recalc!.fiches.length
    setRecalc(null)
    await done(t('pay.recalcDone', { n, date: fmtDate(recalc!.date) }))
  })
  const onCancel = async (motif: string) => { await post(`/api/paie/salaires/${act!.ids[0]}/annuler`, { motif }); await done(t('pay.cancelled')) }
  const pdf = (s: Salaire) => previewPdf(`/api/paie/salaires/${s.id}/fiche?lang=${lang}`, { title: t('pdf.payslip'), filename: `${s.numero}.pdf`, draft: s.statut === 'BROUILLON' }).catch((x) => setErr((x as Error).message))
  // bulk print (P1.4): the slips ticked, in the chosen order; drafts only when ticked (printed with the PROJET watermark)
  const printable = rows.filter((s) => s.statut !== 'ANNULE')
  const picked = printable.filter((s) => pick[s.id] ?? s.statut !== 'BROUILLON')
  const bulkQuery = () => {
    const q = new URLSearchParams({ periode, ordre, lang, ids: picked.map((s) => s.id).join(',') })
    if (picked.some((s) => s.statut === 'BROUILLON')) q.set('brouillons', '1')
    return q.toString()
  }
  const printPdf = () => previewPdf(`/api/paie/salaires/fiches.pdf?${bulkQuery()}`, { title: t('pay.print.title', { periode }), filename: `bulletins-${periode}.pdf` }).catch((x) => setErr((x as Error).message))
  const printZip = () => downloadFile(`/api/paie/salaires/fiches.zip?${bulkQuery()}`).catch((x) => setErr((x as Error).message))
  const open = (a: Act) => { setErr(''); setNote(''); setRecalc(null); setAct(a) }

  const actions = (s: Salaire) => (
    <span className="flex gap-1 whitespace-nowrap">
      <button type="button" aria-label={t('pay.pdf')} title={t('pay.pdf')} onClick={() => pdf(s)} className={iconBtn}><FileText size={16} aria-hidden /></button>
      {chief && s.statut === 'BROUILLON' && <button type="button" aria-label={t('pay.validate')} title={dirty ? t('pay.dirtyHint') : t('pay.validate')} disabled={dirty} onClick={() => open({ kind: 'validate', ids: [s.id] })} className={iconBtn}><Check size={16} aria-hidden /></button>}
      {s.statut === 'VALIDE' && <button type="button" aria-label={t('pay.pay')} title={t('pay.pay')} onClick={() => open({ kind: 'pay', ids: [s.id] })} className={iconBtn}><Wallet size={16} aria-hidden /></button>}
      {chief && s.statut !== 'ANNULE' && <button type="button" aria-label={t('pay.cancel')} title={t('pay.cancel')} onClick={() => open({ kind: 'cancel', ids: [s.id] })} className="rounded p-1.5 text-danger hover:bg-danger-bg"><Ban size={16} aria-hidden /></button>}
    </span>
  )

  const num = (id: Key, header: string): GridCol<Salaire> => ({ id, header, kind: 'number', width: 'w-28', align: 'right',
    value: (s) => {
      if (id === 'irpp' && !isManual(s)) { const c = calc(s); return c.ok ? c.irpp : '' }
      if (id === 'heures_sup' && (Number(val(s, 'hs_heures')) || 0) > 0) { const c = calc(s); return c.ok ? c.heures_sup : '' }
      return val(s, id) ?? ''
    } })
  const ro = (id: string, header: string, render: (s: Salaire) => React.ReactNode, width = 'w-28'): GridCol<Salaire> => ({ id, header, kind: 'readonly', width, align: 'right', value: () => '', render })
  const presence = useQuery({ queryKey: ['paie', 'presence', periode], queryFn: () => api<Record<string, { jours: number; heures: number; non_clos: number }>>('/api/paie/presence', { params: { periode } }), retry: false })
  const cols: GridCol<Salaire>[] = [
    { id: 'emp', header: t('pay.col.employee'), kind: 'readonly', width: 'w-44', value: (s) => s.employe_nom, render: (s) => <span className="truncate text-fg" title={`${s.matricule} · ${s.employe_nom}`}>{s.employe_nom}<span className="ms-1 text-xs text-muted">{s.matricule}</span></span> },
    { id: 'statut', header: t('pay.col.status'), kind: 'readonly', width: 'w-28', value: (s) => s.statut, render: (s) => <StatusBadge kind="pay" value={s.statut} /> },
    // the base salary is the contract: only a chief edits it here (the server refuses it for FINANCE)
    ro('presence', t('pay.col.presence'), (s) => {
      const p = presence.data?.[String(s.employe_id)]
      if (!p) return <span className="text-muted">—</span>
      return <span className="text-xs" title={t('pay.presenceHint')}>{t('pay.presence', { days: p.jours, hours: p.heures })}{p.non_clos > 0 && <span className="block text-warning">{t('pay.presenceOpen', { n: p.non_clos })}</span>}</span>
    }),
    chief ? num('salaire_base', t('pay.col.base')) : ro('salaire_base', t('pay.col.base'), (s) => $(Number(s.salaire_base ?? 0))), num('hs_heures', t('pay.col.otHours')), num('heures_sup', t('pay.col.ot')), num('primes', t('pay.col.bonus')), num('indemnites', t('pay.col.allow')), num('absences', t('pay.col.absence')),
    ro('brut', t('pay.col.brut'), (s) => { const c = calc(s); return c.ok ? $(c.brut) : '—' }),
    ro('cnss', t('pay.col.cnss'), (s) => { const c = calc(s); return c.ok ? $(c.cnss_salarie) : '—' }),
    num('irpp', t('pay.col.irpp')),
    ro('css', t('pay.col.css'), (s) => { const c = calc(s); return c.ok ? $(c.css) : '—' }, 'w-24'),
    num('autres_retenues', t('pay.col.other')), num('avances', t('pay.col.advance')),
    ro('net', t('pay.col.net'), (s) => {
      const c = calc(s)
      if (!c.ok) return <span className="text-danger">{t(`pay.err.${c.error}`)}</span>
      if (advanceTooHigh(s)) return <span className="text-xs text-danger">{t('pay.err.advance', { max: $(s.avances_disponibles) })}</span>
      return <span className="font-semibold">{$(c.net_a_payer)}</span>
    }, 'w-44'),
    ro('act', t('pay.col.actions'), actions, 'w-28'),
  ]

  const m = (n: number) => <span className="num">{money(n, 'TND', i18n.language)}</span>
  const tcols: Col<Salaire>[] = useMemo(() => [
    { id: 'emp', header: t('pay.col.employee'), accessor: (s) => s.employe_nom, cell: (s) => <span><span className="font-medium">{s.employe_nom}</span> <span className="text-xs text-muted">{s.matricule}</span></span> },
    { id: 'numero', header: t('pay.col.numero'), accessor: (s) => s.numero, hidden: true },
    { id: 'brut', header: t('pay.col.brut'), accessor: (s) => s.brut, numeric: true, cell: (s) => m(s.brut) },
    { id: 'cnss', header: t('pay.col.cnss'), accessor: (s) => s.cnss_salarie, numeric: true, cell: (s) => m(s.cnss_salarie) },
    { id: 'irpp', header: t('pay.col.irpp'), accessor: (s) => s.irpp, numeric: true, hidden: true, cell: (s) => m(s.irpp) },
    { id: 'css', header: t('pay.col.css'), accessor: (s) => s.css ?? 0, numeric: true, hidden: true, cell: (s) => m(Number(s.css) || 0) },
    { id: 'avances', header: t('pay.col.advance'), accessor: (s) => s.avances, numeric: true, hidden: true, cell: (s) => m(s.avances) },
    { id: 'net', header: t('pay.col.net'), accessor: (s) => s.net_a_payer, numeric: true, cell: (s) => <b className="num">{money(s.net_a_payer, 'TND', i18n.language)}</b> },
    { id: 'patronal', header: t('pay.col.patronal'), accessor: (s) => s.cnss_patronal, numeric: true, hidden: true, cell: (s) => m(s.cnss_patronal) },
    { id: 'statut', header: t('pay.col.status'), accessor: (s) => s.statut, cell: (s) => <StatusBadge kind="pay" value={s.statut} /> },
    { id: 'paid', header: t('pay.col.paid'), accessor: (s) => (s.date_paiement ? `${s.date_paiement.slice(0, 10)} ${s.mode_paiement ?? ''}` : ''), cell: (s) => (s.statut === 'PAYE' ? <span className="text-sm text-muted">{fmtDate(s.date_paiement)} · {s.mode_paiement ? t(`pay.mode.${s.mode_paiement}`) : ''}{s.reference ? ` · ${s.reference}` : ''}</span> : null) },
    { id: 'act', header: t('pay.col.actions'), accessor: () => '', sortable: false, cell: actions },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, i18n.language, chief, dirty, lang])

  const payTotal = act?.kind === 'pay' ? act.ids.reduce((sum, id) => sum + toM(rows.find((r) => r.id === id)?.net_a_payer), 0) / 1000 : 0
  const modeOpts = MODES.map((x) => ({ value: x, label: t(`pay.mode.${x}`) }))
  const target = act ? rows.find((r) => r.id === act.ids[0]) : undefined
  const kpis: [string, number | undefined][] = [['pay.kpi.brut', data?.totaux.brut], ['pay.kpi.cnss', data?.totaux.cnss_salarie], ['pay.kpi.irpp', data?.totaux.irpp], ['pay.kpi.avances', data?.totaux.avances], ['pay.kpi.net', data?.totaux.net_a_payer], ['pay.kpi.patronal', data?.totaux.cnss_patronal], ['pay.kpi.taxes', (data?.totaux.accident_travail ?? 0) + (data?.totaux.tfp ?? 0) + (data?.totaux.foprolos ?? 0)], ['pay.kpi.cout', data?.totaux.cout_total]]

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label={t('pay.period')} htmlFor="pay-periode"><input id="pay-periode" type="month" value={periode} onChange={(e) => { setPeriode(e.target.value); setEdits({}); setAct(null); setPick({}); setNote(''); setErr('') }} className={`${inputCls} w-44`} /></Field>
        <button type="button" onClick={onPrepare} disabled={busy || !periode} className={btnPrimary}>{t('pay.prepare')}</button>
        {chief && drafts.length > 0 && <button type="button" onClick={() => open({ kind: 'validate', ids: drafts.map((s) => s.id) })} disabled={dirty} title={dirty ? t('pay.dirtyHint') : undefined} className={btn}>{t('pay.validateAll')}</button>}
        {valides.length > 0 && <button type="button" onClick={() => open({ kind: 'pay', ids: valides.map((s) => s.id) })} className={btn}>{t('pay.payAll')}</button>}
        {valides.length > 0 && onTransfer && <button type="button" onClick={onTransfer} className={btn}>{t('pay.toTransfer')}</button>}
        <Field label={t('pay.lang')} htmlFor="pay-lang"><SmartSelect id="pay-lang" options={LANGS.map((l) => ({ value: l, label: t(`pay.lang.${l}`) }))} value={lang} onChange={(v) => setLang(v === null ? 'FR' : String(v))} /></Field>
        {printable.length > 0 && <button type="button" onClick={() => { setPrinting((x) => !x); setAct(null) }} aria-expanded={printing} className={`${btn} inline-flex items-center gap-2`}><Printer size={16} aria-hidden />{t('pay.print.open')}</button>}
        {taux && <p className="ms-auto text-sm text-muted">{t('pay.rates', { s: taux.cnss_salarie + (taux.perte_emploi_salarie ?? 0), p: taux.cnss_patronal + (taux.perte_emploi_patronal ?? 0) })}</p>}
      </div>
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <>
          {data && data.employes_sans_fiche.length > 0 && <p className="mb-3 text-sm text-muted">{t('pay.missing', { names: data.employes_sans_fiche.map((e) => e.nom.trim()).join(', ') })}</p>}
          <Flash text={note} className="mb-3" />
          {err && !act && <p role="alert" className={`${alertCls} mb-3`}>{err}</p>}
          {act?.kind === 'validate' && (
            <Panel title={t('pay.validate')}>
              <p>{t('pay.validateConfirm', { n: act.ids.length })}</p>
              {err && <p role="alert" className={alertCls}>{err}</p>}
              <div className="flex gap-2"><button type="button" onClick={onValidate} disabled={busy} className={btnPrimary}>{t('pay.validateOk')}</button><button type="button" onClick={() => setAct(null)} className={btn}>{t('pay.keep')}</button></div>
            </Panel>
          )}
          {act?.kind === 'pay' && (
            <Panel title={t('pay.payTitle', { n: act.ids.length, total: $(payTotal) })}>
              <p className="text-muted">{t('pay.payHint')}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('pay.mode')} htmlFor="pay-mode"><SmartSelect id="pay-mode" options={modeOpts} value={pay.mode} clearable placeholder={t('pay.modeEach')} onChange={(v) => setPay((p) => ({ ...p, mode: v === null ? null : String(v), compte: null }))} /></Field>
                <Field label={t('pay.account')} htmlFor="pay-compte"><SmartSelect id="pay-compte" options={accountOptions(comptes.data?.comptes, pay.mode ?? 'VIREMENT')} value={pay.compte} clearable loading={comptes.isLoading} placeholder={t('pay.accountDefault')} onChange={(v) => setPay((p) => ({ ...p, compte: v === null ? null : Number(v) }))} /></Field>
                <Field label={t('pay.date')} htmlFor="pay-date"><DateInput id="pay-date" value={pay.date} onChange={(e) => setPay((p) => ({ ...p, date: e.target.value }))} className={inputCls} /></Field>
                <Field label={t('pay.reference')} htmlFor="pay-ref"><input id="pay-ref" value={pay.ref} onChange={(e) => setPay((p) => ({ ...p, ref: e.target.value }))} className={inputCls} /></Field>
              </div>
              {err && <p role="alert" className={alertCls}>{err}</p>}
              {recalc && (chief
                ? <button type="button" onClick={onRecalc} disabled={busy} className={btn}>{t('pay.recalcAtPayment', { date: fmtDate(recalc.date) })}</button>
                : <p className="text-sm text-muted">{t('pay.recalcChief')}</p>)}
              <div className="flex gap-2"><button type="button" onClick={onPay} disabled={busy} className={btnPrimary}>{t('pay.payConfirm')}</button><button type="button" onClick={() => setAct(null)} className={btn}>{t('pay.keep')}</button></div>
            </Panel>
          )}
          {printing && (
            <Panel title={t('pay.print.title', { periode })}>
              <p className="text-sm text-muted">{t('pay.print.hint')}</p>
              <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {printable.map((s) => (
                  <li key={s.id}><label className="flex items-center gap-2"><input type="checkbox" checked={pick[s.id] ?? s.statut !== 'BROUILLON'} onChange={(e) => setPick((p) => ({ ...p, [s.id]: e.target.checked }))} />
                    <span>{s.employe_nom} <span className="text-xs text-muted">{s.matricule}</span></span> <StatusBadge kind="pay" value={s.statut} /></label></li>
                ))}
              </ul>
              <div className="flex flex-wrap items-end gap-2">
                <Field label={t('pay.print.order')} htmlFor="pay-ordre"><SmartSelect id="pay-ordre" options={['matricule', 'nom', 'centre'].map((o) => ({ value: o, label: t(`pay.print.order.${o}`) }))} value={ordre} onChange={(v) => setOrdre(v === null ? 'matricule' : String(v))} /></Field>
                <button type="button" onClick={printPdf} disabled={picked.length === 0} className={btnPrimary}>{t('pay.print.pdf', { n: picked.length })}</button>
                <button type="button" onClick={printZip} disabled={picked.length === 0} className={btn}>{t('pay.print.zip')}</button>
                <button type="button" onClick={() => setPrinting(false)} className={btn}>{t('pay.keep')}</button>
              </div>
            </Panel>
          )}
          {act?.kind === 'cancel' && <CancelPanel title={t('pay.cancelTitle', { numero: target?.numero ?? '' })} hint={t('pay.cancelHint')} onConfirm={onCancel} onClose={() => setAct(null)} />}

          <dl className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            {kpis.map(([k, v]) => <div key={k} className="rounded-xl border border-line bg-surface p-3"><dt className="text-sm text-muted">{t(k)}</dt><dd className="num text-lg font-semibold">{v === undefined ? '…' : $(v)}</dd></div>)}
          </dl>

          {!isLoading && rows.length === 0 && <p className="mb-4 text-muted">{t('pay.empty')}</p>}
          {drafts.length > 0 && (
            <section className="mb-6">
              <div className="mb-2 flex items-center justify-between gap-3"><h2 className="font-semibold">{t('pay.drafts')}</h2>
                <button type="button" onClick={onSave} disabled={busy || !dirty || blocked} className={btnPrimary}>{t('pay.save')}</button></div>
              {taux?.irpp_auto && <p className="mb-2 text-sm text-muted">{t('pay.irppHint')}</p>}
              <p className="mb-2 text-sm text-muted">{t('pay.bonusHint')}</p>
              <LineGrid<Salaire> rows={drafts} columns={cols} fixedRows minWidth="min-w-[1750px]" onCell={setCell} onAdd={() => {}} onRemove={() => {}} addLabel={t('pay.addRow')} removeLabel={t('pay.removeRow')} />
            </section>
          )}
          {(isLoading || others.length > 0) && (
            <section><h2 className="mb-2 font-semibold">{t('pay.others')}</h2>
              <DataTable id="pay-salaires" rows={others} columns={tcols} getRowId={(s) => s.id} loading={isLoading} exportName={`salaires-${periode}`}
                facets={[{ id: 'statut', label: t('pay.col.status'), accessor: (s) => s.statut, format: (v) => t(`status.pay.${v}`, { defaultValue: String(v) }) }]} />
            </section>
          )}
          <ShortfallReport year={periode.slice(0, 4)} />
        </>
      )}
    </div>
  )
}

type Shortfall = { lignes: { employe_id: number; matricule: string; nom: string; annee: number; trimestre: number; nb_fiches: number; base_cnss: number; part_salariale: number; part_patronale: number }[]; total: { part_salariale: number; part_patronale: number } }

/** Review R0.3: read-only statement of the job-loss insurance not applied on old slips (no entry, no slip). */
function ShortfallReport({ year }: { year: string }) {
  const { t, i18n } = useT()
  const [open, setOpen] = useState(false)
  const q = useQuery({ queryKey: ['paie', 'rattrapage', year], enabled: open, queryFn: () => api<Shortfall>('/api/paie/rattrapage-perte-emploi', { params: { annee: year } }) })
  const $ = (n: number) => money(n, 'TND', i18n.language)
  return (
    <details className="mt-6 rounded-xl border border-line p-3 text-sm" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer font-semibold">{t('pay.shortfall.title', { year })}</summary>
      <p className="my-2 text-muted">{t('pay.shortfall.hint')}</p>
      {q.error ? <QueryError error={q.error} onRetry={() => q.refetch()} /> : q.data && (q.data.lignes.length === 0 ? <p className="text-muted">{t('pay.shortfall.none')}</p> : (
        <table className="w-full">
          <thead className="text-left text-muted"><tr><th className="py-1">{t('pay.col.employee')}</th><th>{t('pay.shortfall.quarter')}</th><th className="text-right">{t('pay.shortfall.base')}</th><th className="text-right">{t('pay.shortfall.employee')}</th><th className="text-right">{t('pay.shortfall.employer')}</th></tr></thead>
          <tbody>
            {q.data.lignes.map((l) => <tr key={`${l.employe_id}-${l.annee}-${l.trimestre}`} className="border-t border-line"><td className="py-1">{l.nom} <span className="text-xs text-muted">{l.matricule}</span></td><td>T{l.trimestre} {l.annee}</td><td className="num text-right">{$(l.base_cnss)}</td><td className="num text-right">{$(l.part_salariale)}</td><td className="num text-right">{$(l.part_patronale)}</td></tr>)}
            <tr className="border-t border-line font-semibold"><td className="py-1" colSpan={3}>{t('pay.shortfall.total')}</td><td className="num text-right">{$(q.data.total.part_salariale)}</td><td className="num text-right">{$(q.data.total.part_patronale)}</td></tr>
          </tbody>
        </table>
      ))}
    </details>
  )
}
