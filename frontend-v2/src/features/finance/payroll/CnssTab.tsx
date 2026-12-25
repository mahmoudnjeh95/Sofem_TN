import { TaxPayment, type TaxPaid } from '../vat/TaxPayment'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, FileText } from 'lucide-react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { api, downloadFile } from '../../../lib/api'
import { previewPdf } from '../../../lib/pdfViewer'
import { dateLocale, fmtDate, money } from '../../../lib/format'

type LigneCnss = { matricule: string; nom: string; cnss: string | null; cin: string | null; brut_mois: number[]; brut_trimestre: number; cnss_salarie: number; cnss_patronal: number; accident_travail: number; cotisations: number }
export type DeclarationCnss = {
  paiement?: TaxPaid | null
  annee: number; trimestre: number; mois_libelles: string[]
  employeur: { nom: string; matricule_fiscal: string; numero_cnss: string }
  lignes: LigneCnss[]
  totaux: { brut_mois: number[]; brut_trimestre: number; cnss_salarie: number; cnss_patronal: number; accident_travail: number; cotisations: number }
  alertes: string[]; echeance: string
}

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
      {isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {error && <QueryError error={error} onRetry={() => refetch()} />}
      {data && (
        <section aria-label={t('cnss.title', { n: data.trimestre, y: data.annee })} className="rounded-xl border border-line bg-surface p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold">{t('cnss.title', { n: data.trimestre, y: data.annee })}</h2>
            <p className="text-sm text-muted">{t('cnss.due', { date: fmtDate(data.echeance) })}</p>
          </div>
          {data.alertes.map((a) => <p key={a} role="status" className="mb-2 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{a}</p>)}
          <div className="mb-3"><TaxPayment key={qs} code="CNSS" periode={`${data.annee}-T${data.trimestre}`} due={data.totaux.cotisations} paid={data.paiement} /></div>
          {data.lignes.length === 0 ? <p className="text-muted">{t('cnss.empty')}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-muted">
                  <th className="pb-2 text-start font-medium">{t('cnss.number')}</th><th className="pb-2 text-start font-medium">{t('cnss.employee')}</th>
                  {data.mois_libelles.map((m, i) => <th key={m} className="pb-2 text-end font-medium capitalize">{monthName(data.annee, (data.trimestre - 1) * 3 + i, i18n.language) || m}</th>)}
                  <th className="pb-2 text-end font-medium">{t('cnss.gross')}</th><th className="pb-2 text-end font-medium">{t('cnss.contrib')}</th>
                </tr></thead>
                <tbody>
                  {data.lignes.map((l) => (
                    <tr key={l.matricule} className="border-t border-line">
                      <td className={`num py-1.5 ${l.cnss ? '' : 'text-danger'}`}>{l.cnss || '—'}</td><td className="py-1.5">{l.nom}</td>
                      {l.brut_mois.map((v, i) => <td key={i} className="num py-1.5 text-end">{fmt(v)}</td>)}
                      <td className="num py-1.5 text-end">{fmt(l.brut_trimestre)}</td><td className="num py-1.5 text-end">{fmt(l.cotisations)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t border-line font-semibold">
                  <td /><td className="py-2">{t('cnss.total', { n: data.lignes.length })}</td>
                  {data.totaux.brut_mois.map((v, i) => <td key={i} className="num py-2 text-end">{fmt(v)}</td>)}
                  <td className="num py-2 text-end">{fmt(data.totaux.brut_trimestre)}</td><td data-testid="cnss-total" className="num py-2 text-end">{fmt(data.totaux.cotisations)}</td>
                </tr></tfoot>
              </table>
            </div>
          )}
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
            <div className="flex gap-2"><dt>{t('cnss.employeeShare')}</dt><dd className="num">{fmt(data.totaux.cnss_salarie)}</dd></div>
            <div className="flex gap-2"><dt>{t('cnss.employerShare')}</dt><dd className="num">{fmt(data.totaux.cnss_patronal)}</dd></div>
            <div className="flex gap-2"><dt>{t('cnss.accident')}</dt><dd className="num">{fmt(data.totaux.accident_travail)}</dd></div>
          </dl>
        </section>
      )}
    </div>
  )
}
