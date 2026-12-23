import { Flash } from '../../../components/Flash'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, History, Plus, Trash2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { fmtDate } from '../../../lib/format'
import { Drawer } from '../../../components/Drawer'
import { DateInput } from '../../../components/DateInput'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { alertCls, btn, btnPrimary } from '../payroll/Panels'
import { ConfigChecklist } from '../payroll/ConfigChecklist'
import { useComptes } from '../payroll/api'
import { BanksPanel } from './BanksPanel'

const BANKS = 'banques'

/** Finance › Paramètres financiers (spec P0.8): every rate, amount, scale, due date and payroll account
 *  that can change, with its dated history. A value is never overwritten: a change is a new dated value. */
export type Param = {
  cle: string; libelle: string; sous_section: string; unite: string; type: string; valeurs_enum: string[]; min?: string | null; max?: string | null
  source_legale?: string | null; aide?: string | null; date_effet_requise: boolean; systeme: boolean; editable: boolean; defaut: string
  valeur: string; date_effet?: string | null; source?: string | null; par_defaut: boolean; a_confirmer: boolean
  prochaine?: { date_effet: string; valeur: string; a_confirmer: boolean } | null
}
type ListResp = { date: string; sous_sections: { id: string; libelle: string }[]; parametres: Param[]; a_confirmer: string[]; dernier_jour_declare?: string | null; peut_modifier: boolean }
type HistRow = { id: number; date_effet: string; valeur: string; source?: string | null; commentaire?: string | null; annule: boolean; created_by_nom?: string | null; created_at?: string | null }

const tab = (on: boolean) => `-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${on ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`
const badge = 'inline-flex items-center gap-1 rounded-full bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning'
const ORIGINE = '1900-01-01'
/** The payroll bank account is chosen among the treasury bank accounts (user decision 2), not typed as an id. */
const COMPTE_KEY = 'paie_compte_virement_id'

/** Human display of a stored value (IRPP scale as bands, booleans, lists). */
function showValue(p: Pick<Param, 'type' | 'unite'>, v: string | null | undefined, t: (k: string) => string): string {
  if (v === null || v === undefined || v === '') return '—'
  if (p.type === 'BOOLEEN') return v === 'true' ? t('fp.yes') : t('fp.no')
  if (p.type === 'BAREME_JSON') {
    try {
      const rows = JSON.parse(v) as [number | null, number][]
      let prev = 0
      return rows.map(([b, r]) => { const s = b === null ? `> ${prev}` : `${prev}–${b}`; prev = b ?? prev; return `${s} : ${r} %` }).join(' · ')
    } catch { return v }
  }
  if (p.type === 'LISTE_JSON') { try { return (JSON.parse(v) as unknown[]).join(', ') } catch { return v } }
  const unit = ['texte', 'enum', 'bool', 'JSON', 'compte'].includes(p.unite) ? '' : ` ${p.unite}`
  return `${v}${unit}`
}

export function FinancialParamsPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const [jour, setJour] = useState(isoToday())
  const comptes = useComptes()
  const compteLabel = (v: string) => { const c = (comptes.data?.comptes ?? []).find((x) => String(x.id) === String(v)); return c ? `${c.code} · ${c.nom}` : (v || '—') }
  const [params] = useSearchParams()
  const focus = params.get('cle')
  const [section, setSection] = useState(params.get('tab') || 'paie_cnss')
  const [hist, setHist] = useState<Param | null>(null)
  const [edit, setEdit] = useState<Param | null>(null)
  const [note, setNote] = useState('')
  const list = useQuery({ queryKey: ['parametres-financiers', jour], queryFn: () => api<ListResp>('/api/parametres-financiers', { params: { date: jour } }) })
  const data = list.data
  const rows = useMemo(() => (data?.parametres ?? []).filter((p) => p.sous_section === section), [data, section])
  const toConfirm = (data?.parametres ?? []).filter((p) => p.a_confirmer)
  const refresh = () => qc.invalidateQueries({ queryKey: ['parametres-financiers'] })
  // a link from the payroll checklist (?tab=…&cle=…) opens the right tab and scrolls to the parameter
  useEffect(() => {
    if (!focus || !rows.length) return
    document.getElementById(`fp-row-${focus}`)?.scrollIntoView?.({ block: 'center' })
  }, [focus, rows.length])

  const confirm = async (p: Param) => {
    setNote('')
    try { await api(`/api/parametres-financiers/${p.cle}/confirmer`, { method: 'POST', body: {} }); setNote(t('fp.confirmed', { label: p.libelle })); await refresh() }
    catch (x) { setNote((x as Error).message) }
  }

  return (
    <div>
      <PageHeader title={t('nav.i.financialParams')} subtitle={t('fp.subtitle')} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label={t('fp.asOf')} htmlFor="fp-date"><DateInput id="fp-date" value={jour} onChange={(e) => setJour(e.target.value || isoToday())} className={`${inputCls} w-44`} /></Field>
        {data?.dernier_jour_declare && <p className="text-sm text-muted">{t('fp.lastDeclared', { date: fmtDate(data.dernier_jour_declare) })}</p>}
      </div>
      {toConfirm.length > 0 && (
        <details className="mb-4 rounded-md border border-line bg-warning-bg px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold text-warning"><AlertTriangle size={14} className="mr-1 inline" aria-hidden />{t('fp.toConfirmBanner', { n: toConfirm.length })}</summary>
          <ul className="mt-2 list-disc pl-5">{toConfirm.map((p) => <li key={p.cle}>{p.libelle}</li>)}</ul>
        </details>
      )}
      <ConfigChecklist />
      <Flash text={note} className="mb-3" />
      {list.error ? <QueryError error={list.error} onRetry={() => list.refetch()} /> : (
        <>
          <div role="tablist" className="mb-4 flex flex-wrap gap-x-1 border-b border-line">
            {(data?.sous_sections ?? []).map((s) => <button key={s.id} type="button" role="tab" aria-selected={section === s.id} onClick={() => setSection(s.id)} className={tab(section === s.id)}>{t(`fp.ss.${s.id}`)}</button>)}
            <button type="button" role="tab" aria-selected={section === BANKS} onClick={() => setSection(BANKS)} className={tab(section === BANKS)}>{t('fp.ss.banques')}</button>
          </div>
          {section === BANKS ? <BanksPanel canEdit={!!data?.peut_modifier} /> : (
          <div className="overflow-x-auto rounded-xl border border-line max-sm:px-3">
            <table className="stack-phone w-full text-sm">
              <thead className="bg-surface-2 text-left text-muted">
                <tr><th className="px-3 py-2">{t('fp.col.param')}</th><th className="px-3 py-2">{t('fp.col.value')}</th><th className="px-3 py-2">{t('fp.col.since')}</th><th className="px-3 py-2">{t('fp.col.next')}</th><th className="px-3 py-2">{t('fp.col.source')}</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody>
                {list.isLoading && <tr><td colSpan={6} className="px-3 py-4 text-muted">…</td></tr>}
                {rows.map((p) => (
                  <tr key={p.cle} id={`fp-row-${p.cle}`} className={`border-t border-line align-top ${focus === p.cle ? 'bg-accent-bg' : ''}`}>
                    <td className="px-3 py-2"><div className="font-medium">{p.libelle}</div>{p.aide && <div className="text-xs text-muted">{p.aide}</div>}
                      {p.a_confirmer && <span className={badge}>{t('fp.toConfirm')}</span>}
                      {p.systeme && <span className="mt-1 inline-block rounded bg-surface-3 px-1.5 py-0.5 text-xs text-muted">{t('fp.system')}</span>}</td>
                    <td className="num px-3 py-2">{p.cle === COMPTE_KEY ? compteLabel(p.valeur) : showValue(p, p.valeur, t)}{p.par_defaut && p.valeur !== '' && <span className="ml-1 text-xs text-muted">({t('fp.default')})</span>}</td>
                    <td className="num px-3 py-2 text-muted">{p.date_effet_requise && p.date_effet ? fmtDate(p.date_effet) : '—'}</td>
                    <td className="num px-3 py-2">{p.prochaine ? `${showValue(p, p.prochaine.valeur, t)} — ${fmtDate(p.prochaine.date_effet)}` : ''}</td>
                    <td className="px-3 py-2 text-xs text-muted">{p.source_legale ?? ''}</td>
                    <td className="px-3 py-2">
                      <span className="flex justify-end gap-1 whitespace-nowrap">
                        {!p.systeme && <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-3 hover:text-fg" aria-label={t('fp.history')} title={t('fp.history')} onClick={() => setHist(p)}><History size={16} aria-hidden /></button>}
                        {p.editable && <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-3 hover:text-fg" aria-label={t('fp.newValue')} title={t('fp.newValue')} onClick={() => setEdit(p)}><Plus size={16} aria-hidden /></button>}
                        {p.editable && p.a_confirmer && <button type="button" className="rounded px-2 py-1 text-xs text-accent hover:bg-surface-3" onClick={() => confirm(p)}>{t('fp.confirm')}</button>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>)}
        </>
      )}
      {hist && <HistoryDrawer p={hist} onClose={() => setHist(null)} onChanged={refresh} />}
      {edit && <ValueDrawer p={edit} onClose={() => setEdit(null)} onSaved={async (msg) => { setEdit(null); setNote(msg); await refresh() }} />}
    </div>
  )
}

function HistoryDrawer({ p, onClose, onChanged }: { p: Param; onClose: () => void; onChanged: () => void }) {
  const { t } = useT()
  const [err, setErr] = useState('')
  const h = useQuery({ queryKey: ['parametres-financiers', 'hist', p.cle], queryFn: () => api<{ lignes: HistRow[] }>(`/api/parametres-financiers/${p.cle}/historique`) })
  const today = isoToday()
  const cancel = async (r: HistRow) => {
    setErr('')
    try { await api(`/api/parametres-financiers/valeur/${r.id}/annuler`, { method: 'POST', body: {} }); await h.refetch(); onChanged() }
    catch (x) { setErr((x as Error).message) }
  }
  return (
    <Drawer open onOpenChange={(o) => { if (!o) onClose() }} title={`${t('fp.history')} — ${p.libelle}`} width="max-w-2xl">
      {err && <p role="alert" className={`${alertCls} mb-3`}>{err}</p>}
      <table className="stack-phone w-full text-sm">
        <thead className="text-left text-muted"><tr><th className="py-1">{t('fp.col.date')}</th><th className="py-1">{t('fp.col.value')}</th><th className="py-1">{t('fp.col.source')}</th><th className="py-1">{t('fp.col.author')}</th><th /></tr></thead>
        <tbody>
          {(h.data?.lignes ?? []).map((r) => (
            <tr key={r.id} className={`border-t border-line align-top ${r.annule ? 'text-muted line-through' : ''}`}>
              <td className="num py-1">{r.date_effet.slice(0, 10) === ORIGINE ? t('fp.always') : fmtDate(r.date_effet)}</td>
              <td className="num py-1">{showValue(p, r.valeur, t)}</td>
              <td className="py-1 text-xs">{r.source ?? ''}{r.commentaire ? ` — ${r.commentaire}` : ''}</td>
              <td className="py-1 text-xs">{r.created_by_nom ?? ''} {r.created_at ? fmtDate(r.created_at) : ''}</td>
              <td className="py-1 text-right">{!r.annule && p.editable && p.date_effet_requise && r.date_effet.slice(0, 10) > today &&
                <button type="button" className="rounded p-1 text-danger hover:bg-danger-bg" aria-label={t('fp.cancelValue')} title={t('fp.cancelValue')} onClick={() => cancel(r)}><Trash2 size={14} aria-hidden /></button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Drawer>
  )
}

type Band = { b: string; r: string }
function ValueDrawer({ p, onClose, onSaved }: { p: Param; onClose: () => void; onSaved: (msg: string) => void }) {
  const { t } = useT()
  const [valeur, setValeur] = useState(p.type === 'BAREME_JSON' ? '' : p.valeur ?? '')
  const comptes = useComptes()
  const [bands, setBands] = useState<Band[]>(() => {
    if (p.type !== 'BAREME_JSON') return []
    try { return (JSON.parse(p.valeur) as [number | null, number][]).map(([b, r]) => ({ b: b === null ? '' : String(b), r: String(r) })) } catch { return [{ b: '', r: '' }] }
  })
  const [date, setDate] = useState('')
  const [source, setSource] = useState('')
  const [commentaire, setCommentaire] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const value = () => (p.type === 'BAREME_JSON'
    ? JSON.stringify(bands.map((x, i) => [i === bands.length - 1 && x.b.trim() === '' ? null : Number(x.b.replace(',', '.')), Number(x.r.replace(',', '.'))]))
    : valeur)
  const save = async () => {
    setErr(''); setBusy(true)
    try {
      const body: Record<string, unknown> = { cle: p.cle, valeur: value(), source: source.trim() || undefined, commentaire: commentaire.trim() || undefined }
      if (p.date_effet_requise) body.date_effet = date
      await api('/api/parametres-financiers', { method: 'POST', body })
      onSaved(t('fp.saved', { label: p.libelle }))
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  const input = () => {
    if (p.cle === COMPTE_KEY) return <select id="fp-val" value={valeur} onChange={(e) => setValeur(e.target.value)} className={inputCls}><option value="">—</option>{(comptes.data?.comptes ?? []).filter((c) => c.type === 'BANQUE' && c.actif).map((c) => <option key={c.id} value={String(c.id)}>{`${c.code} · ${c.nom}`}</option>)}</select>
    if (p.type === 'BOOLEEN') return <select id="fp-val" value={valeur} onChange={(e) => setValeur(e.target.value)} className={inputCls}><option value="true">{t('fp.yes')}</option><option value="false">{t('fp.no')}</option></select>
    if (p.type === 'ENUM') return <select id="fp-val" value={valeur} onChange={(e) => setValeur(e.target.value)} className={inputCls}>{p.valeurs_enum.map((v) => <option key={v} value={v}>{v}</option>)}</select>
    if (p.type === 'LISTE_JSON' || p.type === 'TEXTE') return <textarea id="fp-val" rows={p.type === 'TEXTE' ? 2 : 3} value={valeur} onChange={(e) => setValeur(e.target.value)} className={inputCls} />
    if (p.type === 'BAREME_JSON') return (
      <div id="fp-val" className="space-y-2">
        <p className="text-xs text-muted">{t('fp.scaleHint')}</p>
        {bands.map((x, i) => (
          <div key={i} className="flex items-center gap-2">
            <input aria-label={t('fp.scaleBound')} placeholder={i === bands.length - 1 ? t('fp.scaleNoBound') : t('fp.scaleBound')} value={x.b} onChange={(e) => setBands((bs) => bs.map((y, j) => (j === i ? { ...y, b: e.target.value } : y)))} className={`${inputCls} w-40`} inputMode="decimal" />
            <input aria-label={t('fp.scaleRate')} placeholder="%" value={x.r} onChange={(e) => setBands((bs) => bs.map((y, j) => (j === i ? { ...y, r: e.target.value } : y)))} className={`${inputCls} w-24`} inputMode="decimal" />
            <button type="button" className="rounded p-1 text-danger hover:bg-danger-bg" aria-label={t('fp.scaleRemove')} onClick={() => setBands((bs) => bs.filter((_, j) => j !== i))}><Trash2 size={14} aria-hidden /></button>
          </div>
        ))}
        <button type="button" className={btn} onClick={() => setBands((bs) => [...bs, { b: '', r: '' }])}>{t('fp.scaleAdd')}</button>
      </div>
    )
    return <input id="fp-val" value={valeur} onChange={(e) => setValeur(e.target.value)} className={inputCls} inputMode="decimal" />
  }
  return (
    <Drawer open onOpenChange={(o) => { if (!o) onClose() }} title={`${t('fp.newValue')} — ${p.libelle}`}
      footer={<div className="flex gap-2"><button type="button" onClick={save} disabled={busy || (p.date_effet_requise && !date)} className={btnPrimary}>{t('fp.save')}</button><button type="button" onClick={onClose} className={btn}>{t('fp.close')}</button></div>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <p className="text-sm text-muted">{p.date_effet_requise ? t('fp.datedHint') : t('fp.undatedHint')}</p>
        <Field label={`${t('fp.col.value')}${['texte', 'enum', 'bool', 'JSON'].includes(p.unite) ? '' : ` (${p.unite})`}`} htmlFor="fp-val">{input()}</Field>
        {p.date_effet_requise && <Field label={t('fp.effectiveDate')} htmlFor="fp-date-effet"><DateInput id="fp-date-effet" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>}
        <Field label={p.source_legale && p.date_effet_requise ? t('fp.sourceRequired') : t('fp.col.source')} htmlFor="fp-source"><input id="fp-source" value={source} onChange={(e) => setSource(e.target.value)} placeholder={p.source_legale ?? ''} className={inputCls} /></Field>
        <Field label={t('fp.comment')} htmlFor="fp-comment"><input id="fp-comment" value={commentaire} onChange={(e) => setCommentaire(e.target.value)} className={inputCls} /></Field>
        {err && <p role="alert" className={alertCls}>{err}</p>}
      </form>
    </Drawer>
  )
}
