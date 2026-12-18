import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Download, FileText } from 'lucide-react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { api, downloadFile } from '../../../lib/api'
import { previewPdf } from '../../../lib/pdfViewer'
import { dateLocale, fmtDate, money } from '../../../lib/format'
import { isoToday } from '../../../lib/dates'
import { btn, btnPrimary, CancelPanel, okCls } from './Panels'

type Montants = {
  brut_mois: number[]; brut_trimestre: number; base_mois?: number[]; base_trimestre?: number
  cnss_salarie: number; cnss_patronal: number; cnss_salarie_seul?: number; cnss_patronal_seul?: number
  perte_emploi_salarie?: number; perte_emploi_patronal?: number; accident_travail: number; cotisations: number
}
type LigneCnss = Montants & { matricule: string; nom: string; cnss: string | null; cin: string | null }
export type DeclarationCnss = {
  annee: number; trimestre: number; mois_libelles: string[]
  employeur: { nom: string; matricule_fiscal: string; numero_cnss: string }
  lignes: LigneCnss[]
  totaux: Montants
  alertes: string[]; echeance: string
  brouillons?: number
  depot?: { statut: 'DEPOSEE'; date_depot: string; reference: string | null; depose_par: string | null } | null
  peut_deposer?: boolean
}

/** Salary subject to CNSS (review RF.2); a declaration frozen before it only has the gross. */
const base = (m: Montants) => m.base_mois ?? m.brut_mois
const baseTrim = (m: Montants) => m.base_trimestre ?? m.brut_trimestre
const perte = (m: Montants) => (m.perte_emploi_salarie ?? 0) + (m.perte_emploi_patronal ?? 0)

/** The quarter just ended (the one to declare now). */
/** Month name in the interface language (the server sends French). */
const monthName = (y: number, m0: number, lang: string) => new Intl.DateTimeFormat(dateLocale(lang), { month: 'long' }).format(new Date(y, m0, 1))

function lastQuarter(now = new Date()) {
  const q = Math.floor(now.getMonth() / 3)   // current quarter, 0-based
  return q === 0 ? { annee: now.getFullYear() - 1, trimestre: 4 } : { annee: now.getFullYear(), trimestre: q }
}

/** Paie › Déclaration CNSS: the quarter's validated slips per employee, the contributions due, Excel and PDF. */
export function CnssTab() {
  const { t, i18n } = useT()
  const [p, setP] = useState(lastQuarter)
  const [err, setErr] = useState('')
  const qs = `annee=${p.annee}&trimestre=${p.trimestre}`
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['paie-cnss', p.annee, p.trimestre], queryFn: () => api<DeclarationCnss>(`/api/paie/cnss?${qs}`) })
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const run = (fn: () => Promise<unknown>) => { setErr(''); fn().catch((e) => setErr((e as Error).message)) }
  const [year] = useState(() => new Date().getFullYear())
  const qc = useQueryClient()
  const [dep, setDep] = useState({ date: isoToday(), ref: '' })
  const [note, setNote] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['paie-cnss'] })
  // review RF.1: "Marquer déposée" freezes the quarter (figures, PDF) and locks its slips
  const deposer = () => run(async () => {
    setNote('')
    await api('/api/paie/cnss/deposer', { method: 'POST', body: { annee: p.annee, trimestre: p.trimestre, date_depot: dep.date, reference: dep.ref.trim() || null } })
    setNote(t('cnss.filed', { n: p.trimestre, y: p.annee })); await refresh()
  })
  const annulerDepot = async (motif: string) => {
    await api('/api/paie/cnss/annuler-depot', { method: 'POST', body: { annee: p.annee, trimestre: p.trimestre, motif } })
    setCancelling(false); setNote(t('cnss.unfiled')); await refresh()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('cnss.quarter')} htmlFor="cnss-q">
          <select id="cnss-q" value={p.trimestre} onChange={(e) => setP({ ...p, trimestre: Number(e.target.value) })} className={inputCls}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{t('cnss.q', { n })}</option>)}
          </select>
        </Field>
        <Field label={t('cnss.year')} htmlFor="cnss-y">
          <select id="cnss-y" value={p.annee} onChange={(e) => setP({ ...p, annee: Number(e.target.value) })} className={inputCls}>
            {[year - 2, year - 1, year].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Field>
        <button type="button" className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent"
          onClick={() => run(() => downloadFile(`/api/paie/cnss/xlsx?${qs}`))}><Download size={16} aria-hidden />{t('cnss.excel')}</button>
        <button type="button" className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent"
          onClick={() => run(() => previewPdf(`/api/paie/cnss/pdf?${qs}`, { title: t('cnss.title', { n: p.trimestre, y: p.annee }) }))}><FileText size={16} aria-hidden />{t('cnss.pdf')}</button>
      </div>
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      {note && <p role="status" className={okCls}>{note}</p>}
      {isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {error && <QueryError error={error} onRetry={() => refetch()} />}
      {data && (
        <section aria-label={t('cnss.title', { n: data.trimestre, y: data.annee })} className="rounded-xl border border-line bg-surface p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold">{t('cnss.title', { n: data.trimestre, y: data.annee })}</h2>
            <p className="text-sm text-muted">{t('cnss.due', { date: fmtDate(data.echeance) })}</p>
          </div>
          {data.depot ? (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md bg-success-bg px-3 py-2 text-success" data-testid="cnss-depot">
              <CheckCircle2 size={16} aria-hidden />
              <span>{t('cnss.depot', { date: fmtDate(data.depot.date_depot) })}{data.depot.reference ? ` — ${t('cnss.ref')} ${data.depot.reference}` : ''}{data.depot.depose_par ? ` — ${data.depot.depose_par}` : ''}</span>
              {data.peut_deposer && !cancelling && <button type="button" className={`${btn} text-sm`} onClick={() => setCancelling(true)}>{t('cnss.unfile')}</button>}
            </div>
          ) : data.peut_deposer && data.lignes.length > 0 && (
            <div className="mb-3 flex flex-wrap items-end gap-3 rounded-md border border-line p-3">
              <Field label={t('cnss.depotDate')} htmlFor="cnss-date"><input id="cnss-date" type="date" value={dep.date} onChange={(e) => setDep({ ...dep, date: e.target.value })} className={inputCls} /></Field>
              <Field label={t('cnss.depotRef')} htmlFor="cnss-ref"><input id="cnss-ref" value={dep.ref} onChange={(e) => setDep({ ...dep, ref: e.target.value })} className={inputCls} /></Field>
              <button type="button" className={btnPrimary} disabled={!!data.brouillons || !dep.date} onClick={deposer}>{t('cnss.file')}</button>
              <p className="basis-full text-sm text-muted">{t('cnss.fileHint')}</p>
            </div>
          )}
          {cancelling && <CancelPanel title={t('cnss.unfileTitle', { n: data.trimestre, y: data.annee })} hint={t('cnss.unfileHint')} onConfirm={annulerDepot} onClose={() => setCancelling(false)} />}
          {data.alertes.map((a) => <p key={a} role="status" className="mb-2 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{a}</p>)}
          {data.lignes.length === 0 ? <p className="text-muted">{t('cnss.empty')}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-muted">
                  <th className="pb-2 text-start font-medium">{t('cnss.number')}</th><th className="pb-2 text-start font-medium">{t('cnss.employee')}</th>
                  {data.mois_libelles.map((m, i) => <th key={m} className="pb-2 text-end font-medium capitalize">{monthName(data.annee, (data.trimestre - 1) * 3 + i, i18n.language) || m}</th>)}
                  <th className="pb-2 text-end font-medium">{t('cnss.gross')}</th><th className="pb-2 text-end font-medium">{t('cnss.jobLoss')}</th><th className="pb-2 text-end font-medium">{t('cnss.contrib')}</th>
                </tr></thead>
                <tbody>
                  {data.lignes.map((l) => (
                    <tr key={l.matricule} className="border-t border-line">
                      <td className={`num py-1.5 ${l.cnss ? '' : 'text-danger'}`}>{l.cnss || '—'}</td><td className="py-1.5">{l.nom}</td>
                      {base(l).map((v, i) => <td key={i} className="num py-1.5 text-end">{fmt(v)}</td>)}
                      <td className="num py-1.5 text-end">{fmt(baseTrim(l))}</td><td className="num py-1.5 text-end">{fmt(perte(l))}</td><td className="num py-1.5 text-end">{fmt(l.cotisations)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t border-line font-semibold">
                  <td /><td className="py-2">{t('cnss.total', { n: data.lignes.length })}</td>
                  {base(data.totaux).map((v, i) => <td key={i} className="num py-2 text-end">{fmt(v)}</td>)}
                  <td className="num py-2 text-end">{fmt(baseTrim(data.totaux))}</td><td className="num py-2 text-end">{fmt(perte(data.totaux))}</td><td data-testid="cnss-total" className="num py-2 text-end">{fmt(data.totaux.cotisations)}</td>
                </tr></tfoot>
              </table>
            </div>
          )}
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
            <div className="flex gap-2"><dt>{t('cnss.employeeShare')}</dt><dd className="num">{fmt(data.totaux.cnss_salarie_seul ?? data.totaux.cnss_salarie)}</dd></div>
            <div className="flex gap-2"><dt>{t('cnss.jobLossEmployee')}</dt><dd className="num">{fmt(data.totaux.perte_emploi_salarie ?? 0)}</dd></div>
            <div className="flex gap-2"><dt>{t('cnss.employerShare')}</dt><dd className="num">{fmt(data.totaux.cnss_patronal_seul ?? data.totaux.cnss_patronal)}</dd></div>
            <div className="flex gap-2"><dt>{t('cnss.jobLossEmployer')}</dt><dd className="num">{fmt(data.totaux.perte_emploi_patronal ?? 0)}</dd></div>
            <div className="flex gap-2"><dt>{t('cnss.accident')}</dt><dd className="num">{fmt(data.totaux.accident_travail)}</dd></div>
          </dl>
        </section>
      )}
    </div>
  )
}
