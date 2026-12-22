import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { api, getSession } from '../../../lib/api'
import { fmtDate, money } from '../../../lib/format'
import { DateInput } from '../../../components/DateInput'

export type Immo = {
  id: number; code: string; designation: string; categorie: string; compte_comptable: string; compte_amortissement: string
  date_acquisition: string; date_mise_service?: string | null; valeur_ht: number; montant_tva: number; tva_deductible: boolean
  taux_amortissement: number; valeur_residuelle: number; statut: string; date_sortie?: string | null; prix_cession?: number | null
  fournisseur_nom?: string | null; machine_nom?: string | null; reference_facture?: string | null; notes?: string | null
  cout: number; cumul: number; vnc: number; dotation_annee: number
}
type List = { au: string; immobilisations: Immo[]; totaux: { cout: number; cumul: number; vnc: number; dotation_annee: number } }
type Detail = Immo & { plan: { annee: number; base: number; dotation: number; cumul: number; vnc: number }[] }
type Cat = { code: string; compte: string; taux: number }
type Tableau = { annee: number; lignes: Record<string, number | string>[]; totaux: Record<string, number> }

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-50'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50'
const th = 'px-2 py-2 font-medium'
const td = 'px-2 py-1.5'
const today = () => new Date().toISOString().slice(0, 10)
const num = (s: string) => Number((s || '0').replace(/\s/g, '').replace(',', '.')) || 0
const TAB_COLS = ['brut_debut', 'acquisitions', 'sorties', 'brut_fin', 'amort_debut', 'dotations', 'amort_sorties', 'amort_fin', 'vnc_fin'] as const

export function FixedAssetsPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const chief = ['ADMIN', 'MANAGER'].includes(getSession()?.role ?? '')
  const [tab, setTab] = useState<'list' | 'table'>('list')
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  const list = useQuery({ queryKey: ['immos'], queryFn: () => api<List>('/api/immobilisations') })
  const cats = useQuery({ queryKey: ['immos', 'cats'], queryFn: () => api<Cat[]>('/api/immobilisations/categories') })
  const tableau = useQuery({ queryKey: ['immos', 'tableau', year], enabled: tab === 'table', queryFn: () => api<Tableau>('/api/immobilisations/tableau', { params: { annee: year } }) })
  const refresh = () => qc.invalidateQueries({ queryKey: ['immos'] })
  const m = (v: number | undefined) => money(v ?? 0)
  const status = (s: string) => <span className={`rounded px-2 py-0.5 text-xs font-medium ${s === 'EN_SERVICE' ? 'bg-success-bg text-success' : 'bg-surface-2 text-muted'}`}>{t(`fa.status.${s}`)}</span>
  const cols: Col<Immo>[] = [
    { id: 'code', header: t('fa.code'), accessor: (r) => r.code, cell: (r) => <span className="num font-medium">{r.code}</span> },
    { id: 'designation', header: t('fa.designation'), accessor: (r) => r.designation },
    { id: 'statut', header: t('fa.status.label'), accessor: (r) => r.statut, cell: (r) => status(r.statut) },
    { id: 'categorie', header: t('fa.category'), accessor: (r) => r.categorie, cell: (r) => t(`fa.cat.${r.categorie}`) },
    { id: 'date', header: t('fa.inService'), accessor: (r) => r.date_mise_service ?? r.date_acquisition, cell: (r) => <span className="num">{fmtDate(r.date_mise_service ?? r.date_acquisition)}</span> },
    { id: 'taux', header: t('fa.rate'), numeric: true, accessor: (r) => Number(r.taux_amortissement), cell: (r) => <span className="num">{Number(r.taux_amortissement)} %</span> },
    { id: 'cout', header: t('fa.cost'), numeric: true, accessor: (r) => r.cout, cell: (r) => <span className="num">{m(r.cout)}</span> },
    { id: 'cumul', header: t('fa.accumulated'), numeric: true, accessor: (r) => r.cumul, cell: (r) => <span className="num">{m(r.cumul)}</span> },
    { id: 'vnc', header: t('fa.nbv'), numeric: true, accessor: (r) => r.vnc, cell: (r) => <span className="num font-semibold">{m(r.vnc)}</span> },
  ]
  const tot = list.data?.totaux
  return (
    <div>
      <PageHeader title={t('fa.title')} subtitle={t('fa.subtitle')}
        actions={chief && <button type="button" className={primary} onClick={() => { setCreating(true); setMsg('') }}><Plus size={16} aria-hidden />{t('fa.new')}</button>} />
      <div role="tablist" className="mb-4 flex gap-2 border-b border-line">
        {(['list', 'table'] as const).map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>{t(`fa.tab.${k}`)}</button>
        ))}
      </div>
      {msg && <p role="status" className="mb-4 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {tab === 'list' && (list.error ? <QueryError error={list.error} onRetry={() => list.refetch()} /> : (
        <>
          {tot && (
            <div className="mb-5 grid gap-4 sm:grid-cols-4" data-testid="fa-totals">
              {([['cost', tot.cout], ['accumulated', tot.cumul], ['nbv', tot.vnc], ['yearCharge', tot.dotation_annee]] as const).map(([k, v]) => (
                <div key={k} className="rounded-xl border border-line bg-surface p-4"><div className="text-sm text-muted">{t(`fa.${k}`)}</div><div className="num mt-1 text-xl font-semibold">{m(v)}</div></div>
              ))}
            </div>
          )}
          <DataTable id="fixed-assets" rows={list.data?.immobilisations ?? []} columns={cols} getRowId={(r) => r.id} loading={list.isLoading}
            exportName="immobilisations" onRowClick={(r) => setOpenId(r.id)}
            facets={[{ id: 'statut', label: t('fa.status.label'), accessor: (r: Immo) => r.statut, format: (v) => t(`fa.status.${v}`) }]} />
        </>
      ))}
      {tab === 'table' && (
        <section className="space-y-3">
          <Field label={t('fa.year')} htmlFor="fa-year" className="w-40">
            <input id="fa-year" type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || year)} className={`${inputCls} num`} />
          </Field>
          {tableau.error ? <QueryError error={tableau.error} onRetry={() => tableau.refetch()} /> : !tableau.data ? <p className="text-muted">{t('common.loading')}</p> : (
            <div className="overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="w-full text-start text-sm" data-testid="fa-tableau">
                <thead><tr className="text-muted"><th className={th}>{t('fa.account')}</th>{TAB_COLS.map((c) => <th key={c} className={`${th} text-end`}>{t(`fa.tc.${c}`)}</th>)}</tr></thead>
                <tbody>
                  {tableau.data.lignes.length === 0 && <tr><td colSpan={10} className={`${td} text-muted`}>{t('fa.none')}</td></tr>}
                  {tableau.data.lignes.map((l) => <tr key={String(l.compte)} className="border-t border-line"><td className={`${td} num`}>{l.compte}</td>{TAB_COLS.map((c) => <td key={c} className={`${td} num text-end`}>{m(Number(l[c]))}</td>)}</tr>)}
                  {tableau.data.lignes.length > 0 && <tr className="border-t-2 border-line font-semibold"><td className={td}>{t('fa.total')}</td>{TAB_COLS.map((c) => <td key={c} className={`${td} num text-end`}>{m(tableau.data!.totaux[c])}</td>)}</tr>}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <Drawer open={creating} onOpenChange={setCreating} title={t('fa.new')}>
        {creating && <AssetForm cats={cats.data ?? []} onDone={(code) => { setCreating(false); setMsg(t('fa.created', { code })); refresh() }} onCancel={() => setCreating(false)} />}
      </Drawer>
      <Drawer open={openId !== null} onOpenChange={(o) => !o && setOpenId(null)} title={t('fa.detail')} width="max-w-2xl">
        {openId !== null && <AssetDetail id={openId} chief={chief} onChanged={(s) => { setMsg(s); refresh() }} />}
      </Drawer>
    </div>
  )
}

function AssetForm({ cats, onDone, onCancel }: { cats: Cat[]; onDone: (code: string) => void; onCancel: () => void }) {
  const { t } = useT()
  const [f, setF] = useState({ designation: '', categorie: 'MATERIEL_INDUSTRIEL', compte: '', taux: '', date_acquisition: today(), date_mise_service: '', ht: '', tva: '', deductible: true, residuelle: '', reference: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const cat = cats.find((c) => c.code === f.categorie)
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }))
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const r = await api<{ code: string }>('/api/immobilisations', {
        method: 'POST',
        body: { designation: f.designation.trim(), categorie: f.categorie, compte_comptable: f.compte || null, date_acquisition: f.date_acquisition,
          date_mise_service: f.date_mise_service || null, valeur_ht: num(f.ht), montant_tva: num(f.tva), tva_deductible: f.deductible,
          taux_amortissement: f.taux === '' ? null : num(f.taux), valeur_residuelle: num(f.residuelle), reference_facture: f.reference || null },
      })
      onDone(r.code)
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={save} className="space-y-4">
      {err && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      <Field label={t('fa.designation')} htmlFor="fa-des"><input id="fa-des" required value={f.designation} onChange={(e) => set('designation', e.target.value)} className={inputCls} /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('fa.category')} htmlFor="fa-cat"><SmartSelect id="fa-cat" options={cats.map((c) => ({ value: c.code, label: t(`fa.cat.${c.code}`) }))} value={f.categorie} onChange={(v) => v !== null && set('categorie', String(v))} /></Field>
        <Field label={t('fa.account')} htmlFor="fa-compte"><input id="fa-compte" inputMode="numeric" placeholder={cat?.compte} value={f.compte} onChange={(e) => set('compte', e.target.value.replace(/\D/g, ''))} className={`${inputCls} num`} /></Field>
        <Field label={t('fa.rate')} htmlFor="fa-taux"><input id="fa-taux" inputMode="decimal" placeholder={cat ? `${cat.taux}` : ''} value={f.taux} onChange={(e) => set('taux', e.target.value)} className={`${inputCls} num`} /></Field>
        <Field label={t('fa.acquired')} htmlFor="fa-acq"><DateInput id="fa-acq" required value={f.date_acquisition} onChange={(e) => set('date_acquisition', e.target.value)} className={inputCls} /></Field>
        <Field label={t('fa.inService')} htmlFor="fa-mes"><DateInput id="fa-mes" value={f.date_mise_service} onChange={(e) => set('date_mise_service', e.target.value)} className={inputCls} /></Field>
        <Field label={t('fa.invoiceRef')} htmlFor="fa-ref"><input id="fa-ref" value={f.reference} onChange={(e) => set('reference', e.target.value)} className={inputCls} /></Field>
        <Field label={t('fa.valueHt')} htmlFor="fa-ht"><input id="fa-ht" required inputMode="decimal" value={f.ht} onChange={(e) => set('ht', e.target.value)} className={`${inputCls} num`} /></Field>
        <Field label={t('fa.vat')} htmlFor="fa-tva"><input id="fa-tva" inputMode="decimal" value={f.tva} onChange={(e) => set('tva', e.target.value)} className={`${inputCls} num`} /></Field>
        <Field label={t('fa.residual')} htmlFor="fa-res"><input id="fa-res" inputMode="decimal" value={f.residuelle} onChange={(e) => set('residuelle', e.target.value)} className={`${inputCls} num`} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.deductible} onChange={(e) => set('deductible', e.target.checked)} />{t('fa.vatDeductible')}</label>
      <p className="text-sm text-muted">{t('fa.formHint')}</p>
      <div className="flex gap-3">
        <button type="submit" className={primary} disabled={busy}>{t('common.save')}</button>
        <button type="button" className={btn} onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  )
}

function AssetDetail({ id, chief, onChanged }: { id: number; chief: boolean; onChanged: (msg: string) => void }) {
  const { t } = useT()
  const q = useQuery({ queryKey: ['immos', id], queryFn: () => api<Detail>(`/api/immobilisations/${id}`) })
  const [mode, setMode] = useState<'' | 'CESSION' | 'REBUT' | 'ANNULATION'>('')
  const [date, setDate] = useState(today())
  const [prix, setPrix] = useState('')
  const [motif, setMotif] = useState('')
  const [err, setErr] = useState('')
  const m = (v: number | undefined) => money(v ?? 0)
  if (q.error) return <QueryError error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  if (!d) return <p className="text-muted">{t('common.loading')}</p>
  const go = async () => {
    setErr('')
    try {
      const r = await api<{ resultat?: number }>(`/api/immobilisations/${id}/sortie`, { method: 'POST', body: { type: mode, date_sortie: date, prix_cession: num(prix), motif: motif || null } })
      setMode('')
      onChanged(mode === 'ANNULATION' ? t('fa.cancelled') : t('fa.disposed', { result: m(r.resultat) }))
      q.refetch()
    } catch (x) { setErr((x as Error).message) }
  }
  const info: [string, string][] = [
    [t('fa.code'), d.code], [t('fa.category'), t(`fa.cat.${d.categorie}`)], [t('fa.account'), `${d.compte_comptable} / ${d.compte_amortissement}`],
    [t('fa.acquired'), fmtDate(d.date_acquisition)], [t('fa.inService'), fmtDate(d.date_mise_service ?? d.date_acquisition)],
    [t('fa.rate'), `${Number(d.taux_amortissement)} %`], [t('fa.cost'), m(d.cout)], [t('fa.accumulated'), m(d.cumul)], [t('fa.nbv'), m(d.vnc)],
  ]
  if (d.date_sortie) info.push([t('fa.exit'), `${fmtDate(d.date_sortie)}${d.prix_cession ? ` — ${m(Number(d.prix_cession))}` : ''}`])
  return (
    <div className="space-y-5">
      <h3 className="text-lg font-semibold">{d.designation}</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">{info.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="num">{v}</dd></div>)}</dl>
      <section>
        <h4 className="mb-2 font-semibold">{t('fa.schedule')}</h4>
        <table className="w-full text-start text-sm" data-testid="fa-plan">
          <thead><tr className="text-muted"><th className={th}>{t('fa.year')}</th><th className={`${th} text-end`}>{t('fa.charge')}</th><th className={`${th} text-end`}>{t('fa.accumulated')}</th><th className={`${th} text-end`}>{t('fa.nbv')}</th></tr></thead>
          <tbody>{d.plan.map((p) => <tr key={p.annee} className="border-t border-line"><td className={`${td} num`}>{p.annee}</td><td className={`${td} num text-end`}>{m(p.dotation)}</td><td className={`${td} num text-end`}>{m(p.cumul)}</td><td className={`${td} num text-end`}>{m(p.vnc)}</td></tr>)}</tbody>
        </table>
      </section>
      {chief && d.statut === 'EN_SERVICE' && (
        <section className="space-y-3 border-t border-line pt-4">
          {err && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
          {!mode ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => setMode('CESSION')}>{t('fa.sell')}</button>
              <button type="button" className={btn} onClick={() => setMode('REBUT')}>{t('fa.scrap')}</button>
              <button type="button" className={`${btn} text-danger`} onClick={() => setMode('ANNULATION')}>{t('fa.cancel')}</button>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-accent p-4">
              <p className="font-medium">{t(`fa.ask.${mode}`)}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {mode !== 'ANNULATION' && <Field label={t('fa.exitDate')} htmlFor="fa-ds"><DateInput id="fa-ds" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>}
                {mode === 'CESSION' && <Field label={t('fa.price')} htmlFor="fa-prix"><input id="fa-prix" inputMode="decimal" value={prix} onChange={(e) => setPrix(e.target.value)} className={`${inputCls} num`} /></Field>}
                <Field label={t('fa.reason')} htmlFor="fa-motif"><input id="fa-motif" value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} /></Field>
              </div>
              <div className="flex gap-3">
                <button type="button" className={primary} onClick={go}>{t('fa.confirm')}</button>
                <button type="button" className={btn} onClick={() => setMode('')}>{t('common.cancel')}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
