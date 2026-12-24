import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { api, apiForm, downloadFile } from '../../../lib/api'
import { fmtDate, money } from '../../../lib/format'

type Colonne = { cle: string; libelle: string; obligatoire: boolean; aide: string; exemple: string }
export type Entite = { cle: string; libelle: string; autorise: boolean; colonnes: Colonne[] }
type Statut = 'CREER' | 'EXISTE' | 'ERREUR'
type Ligne = { ligne: number; statut: Statut; message: string | null; valeurs: Record<string, unknown> }
export type Analyse = { lignes: Ligne[]; resume: Record<Statut, number>; colonnes_ignorees: string[] }
export type Resultat = { resume: { crees: number; ignores: number; erreurs: number }; erreurs: { ligne: number; message: string }[] }

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent disabled:opacity-60'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
const tone: Record<Statut, string> = { CREER: 'text-success', EXISTE: 'text-muted', ERREUR: 'text-danger' }

/** Paramètres › Import: a new company's customers, suppliers, stock (opening quantities) and catalogue from Excel or CSV. */
export function ImportPage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const { data: entites, isLoading, error, refetch } = useQuery({ queryKey: ['import-entites'], queryFn: () => api<Entite[]>('/api/import/entites') })
  const [cle, setCle] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [analyse, setAnalyse] = useState<Analyse | null>(null)
  const [resultat, setResultat] = useState<Resultat | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [onlyProblems, setOnlyProblems] = useState(false)

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error || !entites) return <QueryError error={error} onRetry={() => refetch()} />
  const usable = entites.filter((e) => e.autorise)
  const cur = usable.find((e) => e.cle === cle) ?? usable[0]
  if (!cur) return <p>{t('imp.none')}</p>
  const reset = () => { setFile(null); setAnalyse(null); setResultat(null); setErr('') }
  const form = () => { const f = new FormData(); f.append('fichier', file as File); return f }
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }
  const doAnalyse = () => run(async () => { setResultat(null); setAnalyse(await apiForm<Analyse>(`/api/import/${cur.cle}/analyser`, form())) })
  const doImport = () => run(async () => {
    const r = await apiForm<Resultat>(`/api/import/${cur.cle}/importer`, form())
    setResultat(r); setAnalyse(null)
    void qc.invalidateQueries()
  })
  const doRejects = (bad: { ligne: number; message: string | null }[]) => run(async () => {
    const f = form(); f.append('motifs', JSON.stringify(bad.map((x) => ({ ligne: x.ligne, message: x.message }))))
    await downloadFile(`/api/import/${cur.cle}/rejets`, f)
  })
  const rejects = (analyse?.lignes ?? []).filter((l) => l.statut === 'ERREUR')
  const lines = (analyse?.lignes ?? []).filter((l) => !onlyProblems || l.statut !== 'CREER')

  return (
    <div className="max-w-5xl">
      <PageHeader title={t('nav.i.dataImport')} subtitle={t('imp.subtitle')} />
      <div role="tablist" aria-label={t('imp.what')} className="mb-4 flex flex-wrap gap-2">
        {usable.map((e) => (
          <button key={e.cle} type="button" role="tab" aria-selected={e.cle === cur.cle} onClick={() => { setCle(e.cle); reset() }}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium ${e.cle === cur.cle ? 'border-accent bg-accent-bg text-accent' : 'border-line hover:border-accent'}`}>
            {t(`imp.entity.${e.cle}`, { defaultValue: e.libelle })}
          </button>
        ))}
      </div>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="mb-1 text-base font-semibold">{t('imp.step1')}</h2>
        <p className="mb-3 text-sm text-muted">{t('imp.step1Hint')}</p>
        <button type="button" className={btn} onClick={() => run(() => downloadFile(`/api/import/${cur.cle}/modele`))}><Download size={16} aria-hidden />{t('imp.template')}</button>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-accent">{t('imp.columns', { n: cur.colonnes.length })}</summary>
          <ul className="mt-2 space-y-1">
            {cur.colonnes.map((c) => <li key={c.cle}><span className="font-medium">{c.libelle}</span>{c.obligatoire && <span className="text-danger"> *</span>}{c.aide && <span className="text-muted"> — {c.aide}</span>}</li>)}
          </ul>
        </details>
      </section>

      <section className="mt-4 rounded-xl border border-line bg-surface p-5">
        <h2 className="mb-1 text-base font-semibold">{t('imp.step2')}</h2>
        <p className="mb-3 text-sm text-muted">{t('imp.step2Hint')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className={`${btn} cursor-pointer`}><FileSpreadsheet size={16} aria-hidden />{file ? file.name : t('imp.choose')}
            <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only" aria-label={t('imp.file')}
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setAnalyse(null); setResultat(null) }} />
          </label>
          <button type="button" className={primary} disabled={!file || busy} onClick={doAnalyse}><Upload size={16} aria-hidden />{t('imp.analyse')}</button>
        </div>
        {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      </section>

      {analyse && (
        <section aria-label={t('imp.preview')} className="mt-4 rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-2 text-base font-semibold">{t('imp.preview')}</h2>
          <p role="status" className="mb-3 flex flex-wrap gap-4 text-sm">
            <span className="text-success">{t('imp.toCreate', { n: analyse.resume.CREER })}</span>
            <span className="text-muted">{t('imp.existing', { n: analyse.resume.EXISTE })}</span>
            <span className="text-danger">{t('imp.errors', { n: analyse.resume.ERREUR })}</span>
          </p>
          {analyse.colonnes_ignorees.length > 0 && <p className="mb-3 text-sm text-warning">{t('imp.ignoredCols', { cols: analyse.colonnes_ignorees.join(', ') })}</p>}
          <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />{t('imp.onlyProblems')}</label>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-muted"><th className="pb-2 text-start font-medium">{t('imp.line')}</th><th className="pb-2 text-start font-medium">{t('imp.name')}</th><th className="pb-2 text-start font-medium">{t('imp.outcome')}</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.ligne} className="border-t border-line align-top">
                    <td className="num py-1.5 pe-3">{l.ligne}</td>
                    <td className="py-1.5 pe-3">{String(l.valeurs.nom ?? '—')}{l.valeurs.montant != null && <span className="block text-muted">{/* read back as understood: 1.234 or 1,234 */}<span className="num">{money(Number(l.valeurs.montant), 'TND', i18n.language)}</span>{[l.valeurs.reference, l.valeurs.date_facture && fmtDate(String(l.valeurs.date_facture))].filter(Boolean).map((x) => ` · ${x}`).join('')}</span>}</td>
                    <td className={`py-1.5 ${tone[l.statut]}`}>{t(`imp.st.${l.statut}`)}{l.message ? ` — ${l.message}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" className={primary} disabled={busy || analyse.resume.CREER === 0} onClick={doImport}>{t('imp.confirm', { n: analyse.resume.CREER })}</button>
            {rejects.length > 0 && <button type="button" className={btn} disabled={busy} onClick={() => doRejects(rejects)}><Download size={16} aria-hidden />{t('imp.rejects', { n: rejects.length })}</button>}
            <button type="button" className={btn} onClick={reset}>{t('common.cancel')}</button>
          </div>
        </section>
      )}

      {resultat && (
        <section aria-label={t('imp.done')} className="mt-4 rounded-xl border border-success bg-surface p-5">
          <h2 className="mb-2 flex items-center gap-2 text-base font-semibold"><CheckCircle2 size={18} className="text-success" aria-hidden />{t('imp.done')}</h2>
          <p role="status">{t('imp.result', { c: resultat.resume.crees, i: resultat.resume.ignores, e: resultat.resume.erreurs })}</p>
          {resultat.erreurs.length > 0 && (
            <ul className="mt-2 list-inside list-disc text-sm text-danger">
              {resultat.erreurs.map((x) => <li key={x.ligne}>{t('imp.line')} {x.ligne} — {x.message}</li>)}
            </ul>
          )}
          {resultat.erreurs.length > 0 && file && <button type="button" className={`${btn} mt-3`} disabled={busy} onClick={() => doRejects(resultat.erreurs)}><Download size={16} aria-hidden />{t('imp.rejects', { n: resultat.erreurs.length })}</button>}
        </section>
      )}
    </div>
  )
}
