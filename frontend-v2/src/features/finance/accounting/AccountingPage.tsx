import { Fragment, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Plus, Save, Trash2, X } from 'lucide-react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { api, getSession, openDocument } from '../../../lib/api'
import { fmtDate } from '../../../lib/format'

type Ligne = { compte: string; compte_libelle?: string; auxiliaire?: string | null; tiers?: string | null; libelle: string; debit: number; credit: number }
type Ecriture = { journal: string; date: string; piece: string; libelle: string; debit: number; credit: number; equilibree: boolean; lignes: Ligne[] }
type Journaux = {
  du: string; au: string; nb: number; tronque: boolean; total_debit: number; total_credit: number; desequilibres: number
  journaux: { code: string; libelle: string; nb: number; debit: number; credit: number }[]
  ecritures: Ecriture[]
}
type GlLine = Ligne & { date: string; journal: string; piece: string; solde: number }
type GrandLivre = { compte: string; libelle: string; solde_ouverture: number; total_debit: number; total_credit: number; solde_cloture: number; lignes: GlLine[] }
type BalRow = { compte: string; libelle: string; auxiliaire?: string | null; tiers?: string | null; ouverture_debit: number; ouverture_credit: number; mouvement_debit: number; mouvement_credit: number; solde_debit: number; solde_credit: number }
type BalTot = Omit<BalRow, 'compte' | 'libelle' | 'auxiliaire' | 'tiers'>
type Balance = { lignes: BalRow[]; classes: (BalTot & { classe: string })[]; totaux: Partial<BalTot>; equilibree: boolean }
type Compte = { numero: string; libelle: string; actif: boolean }
type Params = { roles: { role: string; numero: string; libelle: string }[]; tresorerie: { id: number; code: string; nom: string; type: string; compte_comptable: string | null }[] }
type OdRow = { id: number; numero: string; journal: string; date_ecriture: string; libelle: string; piece?: string | null; statut: string; annule_motif?: string | null; montant: number; lignes: Ligne[] | null }
type Draft = { compte: string; auxiliaire: string; libelle: string; debit: string; credit: string }

const TABS = ['journal', 'ledger', 'balance', 'od', 'chart'] as const
type Tab = (typeof TABS)[number]
const th = 'px-2 py-2 font-medium'
const td = 'px-2 py-1.5'
const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-50'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50'
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const emptyLine = (): Draft => ({ compte: '', auxiliaire: '', libelle: '', debit: '', credit: '' })
const num = (s: string) => Number((s || '0').replace(/\s/g, '').replace(',', '.')) || 0

export function AccountingPage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const role = getSession()?.role ?? ''
  const chief = ['ADMIN', 'MANAGER'].includes(role)
  const loc = i18n.language?.startsWith('en') ? 'en-GB' : 'fr-FR'
  const n3 = (v: number | undefined | null) => (v ? v.toLocaleString(loc, { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : '')
  const [today] = useState(() => new Date())
  const [tab, setTab] = useState<Tab>('journal')
  const [du, setDu] = useState(() => iso(new Date(today.getFullYear(), today.getMonth(), 1)))
  const [au, setAu] = useState(() => iso(new Date(today.getFullYear(), today.getMonth() + 1, 0)))
  const [journal, setJournal] = useState('')
  const [compte, setCompte] = useState('411')
  const [glCompte, setGlCompte] = useState('411')
  const [aux, setAux] = useState('')
  const [parAux, setParAux] = useState(false)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const period = { du, au }

  const jr = useQuery({ queryKey: ['compta', 'journaux', du, au], enabled: tab === 'journal', queryFn: () => api<Journaux>('/api/comptabilite/journaux', { params: period }) })
  const gl = useQuery({ queryKey: ['compta', 'gl', glCompte, aux, du, au], enabled: tab === 'ledger' && /^\d+$/.test(glCompte), queryFn: () => api<GrandLivre>('/api/comptabilite/grand-livre', { params: { ...period, compte: glCompte, auxiliaire: aux || undefined } }) })
  const bal = useQuery({ queryKey: ['compta', 'balance', du, au, parAux], enabled: tab === 'balance', queryFn: () => api<Balance>('/api/comptabilite/balance', { params: { ...period, auxiliaire: parAux ? 'true' : undefined } }) })
  const planQ = useQuery({ queryKey: ['compta', 'plan'], queryFn: () => api<Compte[]>('/api/comptabilite/plan') })
  const paramsQ = useQuery({ queryKey: ['compta', 'params'], enabled: tab === 'chart', queryFn: () => api<Params>('/api/comptabilite/parametres') })
  const odQ = useQuery({ queryKey: ['compta', 'od'], enabled: tab === 'od', queryFn: () => api<OdRow[]>('/api/comptabilite/od') })
  const refresh = () => qc.invalidateQueries({ queryKey: ['compta'] })
  const run = async (fn: () => Promise<unknown>, ok: string) => { setErr(''); setMsg(''); try { await fn(); setMsg(ok); refresh(); return true } catch (x) { setErr((x as Error).message); return false } }

  const exportCsv = () => {
    if (tab === 'balance') return run(() => openDocument(`/api/comptabilite/balance.csv?du=${du}&au=${au}${parAux ? '&auxiliaire=true' : ''}`), '')
    return run(() => openDocument(`/api/comptabilite/export.csv?du=${du}&au=${au}${journal ? `&journal=${journal}` : ''}`), '')
  }

  return (
    <div>
      <PageHeader title={t('gl.title')} subtitle={t('gl.subtitle')}
        actions={<button type="button" className={btn} onClick={exportCsv}><Download size={16} aria-hidden />{tab === 'balance' ? t('gl.exportBalance') : t('gl.exportEntries')}</button>} />
      <div role="tablist" className="mb-4 flex flex-wrap gap-2 border-b border-line">
        {TABS.map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => { setTab(k); setErr(''); setMsg('') }}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>{t(`gl.tab.${k}`)}</button>
        ))}
      </div>
      {tab !== 'chart' && tab !== 'od' && (
        <div className="mb-4 grid gap-4 sm:grid-cols-4">
          <Field label={t('gl.from')} htmlFor="gl-du"><input id="gl-du" type="date" value={du} onChange={(e) => setDu(e.target.value)} className={inputCls} /></Field>
          <Field label={t('gl.to')} htmlFor="gl-au"><input id="gl-au" type="date" value={au} onChange={(e) => setAu(e.target.value)} className={inputCls} /></Field>
          {tab === 'ledger' && (
            <>
              <Field label={t('gl.account')} htmlFor="gl-compte">
                <input id="gl-compte" list="gl-plan" value={compte} onChange={(e) => setCompte(e.target.value.replace(/\D/g, ''))}
                  onBlur={() => setGlCompte(compte)} onKeyDown={(e) => { if (e.key === 'Enter') setGlCompte(compte) }} className={`${inputCls} num`} />
              </Field>
              <Field label={t('gl.aux')} htmlFor="gl-aux"><input id="gl-aux" value={aux} onChange={(e) => setAux(e.target.value)} className={inputCls} placeholder={t('gl.auxHint')} /></Field>
            </>
          )}
          {tab === 'balance' && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={parAux} onChange={(e) => setParAux(e.target.checked)} />{t('gl.byAux')}</label>
          )}
        </div>
      )}
      <datalist id="gl-plan">{(planQ.data ?? []).map((c) => <option key={c.numero} value={c.numero}>{c.libelle}</option>)}</datalist>
      {msg && <p role="status" className="mb-4 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}

      {tab === 'journal' && <JournalTab q={jr} journal={journal} setJournal={setJournal} n3={n3} />}
      {tab === 'ledger' && (gl.error ? <QueryError error={gl.error} onRetry={() => gl.refetch()} /> : !gl.data ? <p className="text-muted">{t('common.loading')}</p> : (
        <section aria-label={t('gl.tab.ledger')} className="overflow-x-auto rounded-xl border border-line bg-surface">
          <h2 className="px-4 pt-3 text-lg font-semibold">{gl.data.compte} {gl.data.libelle}</h2>
          <table className="w-full text-left text-sm" data-testid="gl-ledger">
            <thead><tr className="text-muted"><th className={th}>{t('gl.date')}</th><th className={th}>{t('gl.journal')}</th><th className={th}>{t('gl.piece')}</th><th className={th}>{t('gl.account')}</th><th className={th}>{t('gl.label')}</th><th className={`${th} text-right`}>{t('gl.debit')}</th><th className={`${th} text-right`}>{t('gl.credit')}</th><th className={`${th} text-right`}>{t('gl.balanceCol')}</th></tr></thead>
            <tbody>
              <tr className="border-t border-line font-medium"><td className={td} colSpan={7}>{t('gl.opening')}</td><td className={`${td} num text-right`}>{n3(gl.data.solde_ouverture) || '0'}</td></tr>
              {gl.data.lignes.map((l, i) => (
                <tr key={i} className="border-t border-line">
                  <td className={`${td} num`}>{fmtDate(l.date)}</td><td className={td}>{l.journal}</td><td className={`${td} num`}>{l.piece}</td>
                  <td className={`${td} num`}>{l.compte}{l.auxiliaire ? ` · ${l.auxiliaire}` : ''}</td><td className={td}>{l.libelle}{l.tiers ? <span className="text-muted"> — {l.tiers}</span> : null}</td>
                  <td className={`${td} num text-right`}>{n3(l.debit)}</td><td className={`${td} num text-right`}>{n3(l.credit)}</td><td className={`${td} num text-right`}>{n3(l.solde) || '0'}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-line font-semibold"><td className={td} colSpan={5}>{t('gl.closing')}</td><td className={`${td} num text-right`}>{n3(gl.data.total_debit)}</td><td className={`${td} num text-right`}>{n3(gl.data.total_credit)}</td><td className={`${td} num text-right`} data-testid="gl-closing">{n3(gl.data.solde_cloture) || '0'}</td></tr>
            </tbody>
          </table>
        </section>
      ))}
      {tab === 'balance' && (bal.error ? <QueryError error={bal.error} onRetry={() => bal.refetch()} /> : !bal.data ? <p className="text-muted">{t('common.loading')}</p> : (
        <BalanceTab b={bal.data} parAux={parAux} n3={n3} onOpen={(c, a) => { setCompte(c); setGlCompte(c); setAux(a ?? ''); setTab('ledger') }} />
      ))}
      {tab === 'od' && <OdTab q={odQ} plan={planQ.data ?? []} chief={chief} n3={n3} run={run} />}
      {tab === 'chart' && <ChartTab plan={planQ.data ?? []} params={paramsQ.data} chief={chief} run={run} />}
    </div>
  )
}

function JournalTab({ q, journal, setJournal, n3 }: { q: { data?: Journaux; error: unknown; refetch: () => void }; journal: string; setJournal: (j: string) => void; n3: (v: number) => string }) {
  const { t } = useT()
  const d = q.data
  if (q.error) return <QueryError error={q.error} onRetry={() => q.refetch()} />
  if (!d) return <p className="text-muted">{t('common.loading')}</p>
  const rows = journal ? d.ecritures.filter((e) => e.journal === journal) : d.ecritures
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" data-testid="gl-journals">
        <button type="button" onClick={() => setJournal('')} className={`rounded-full border px-3 py-1 text-sm ${!journal ? 'border-accent bg-accent-bg text-accent' : 'border-line'}`}>{t('gl.allJournals')} ({d.nb})</button>
        {d.journaux.map((j) => (
          <button key={j.code} type="button" onClick={() => setJournal(j.code)} title={j.libelle}
            className={`rounded-full border px-3 py-1 text-sm ${journal === j.code ? 'border-accent bg-accent-bg text-accent' : 'border-line'}`}>{j.code} · {t(`gl.j.${j.code}`, { defaultValue: j.libelle })} ({j.nb})</button>
        ))}
      </div>
      {d.desequilibres > 0
        ? <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{t('gl.unbalanced', { nb: d.desequilibres })}</p>
        : <p className="text-sm text-success" data-testid="gl-balanced">{t('gl.allBalanced', { debit: n3(d.total_debit) })}</p>}
      {d.tronque && <p className="text-sm text-muted">{t('gl.truncated')}</p>}
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-left text-sm" data-testid="gl-entries">
          <thead><tr className="text-muted"><th className={th}>{t('gl.account')}</th><th className={th}>{t('gl.label')}</th><th className={th}>{t('gl.aux')}</th><th className={`${th} text-right`}>{t('gl.debit')}</th><th className={`${th} text-right`}>{t('gl.credit')}</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className={`${td} text-muted`}>{t('gl.none')}</td></tr>}
            {rows.map((e, i) => (
              <Fragment key={`${e.journal}-${e.piece}-${i}`}>
                <tr className="border-t-2 border-line bg-bg/40">
                  <td className={`${td} font-medium`} colSpan={5}>
                    <span className="num">{fmtDate(e.date)}</span> · <span className="font-semibold">{e.journal}</span> · <span className="num">{e.piece}</span> — {e.libelle}
                    {!e.equilibree && <span className="ml-2 text-danger">{t('gl.unbalancedOne')}</span>}
                  </td>
                </tr>
                {e.lignes.map((l, k) => (
                  <tr key={k} className="border-t border-line/50">
                    <td className={`${td} num`} title={l.compte_libelle}>{l.compte}</td>
                    <td className={td}>{l.compte_libelle ? <span className="text-muted">{l.compte_libelle} — </span> : null}{l.libelle}</td>
                    <td className={td}>{l.auxiliaire ?? ''}{l.tiers ? <span className="text-muted"> {l.tiers}</span> : null}</td>
                    <td className={`${td} num text-right`}>{n3(l.debit)}</td><td className={`${td} num text-right`}>{n3(l.credit)}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function BalanceTab({ b, parAux, n3, onOpen }: { b: Balance; parAux: boolean; n3: (v: number) => string; onOpen: (c: string, aux?: string | null) => void }) {
  const { t } = useT()
  const byClass = useMemo(() => {
    const m = new Map<string, BalRow[]>()
    for (const r of b.lignes) { const k = r.compte.slice(0, 1); m.set(k, [...(m.get(k) ?? []), r]) }
    return [...m.entries()]
  }, [b.lignes])
  const cells = (r: Partial<BalTot>) => (
    <>
      <td className={`${td} num text-right`}>{n3(r.ouverture_debit ?? 0)}</td><td className={`${td} num text-right`}>{n3(r.ouverture_credit ?? 0)}</td>
      <td className={`${td} num text-right`}>{n3(r.mouvement_debit ?? 0)}</td><td className={`${td} num text-right`}>{n3(r.mouvement_credit ?? 0)}</td>
      <td className={`${td} num text-right font-medium`}>{n3(r.solde_debit ?? 0)}</td><td className={`${td} num text-right font-medium`}>{n3(r.solde_credit ?? 0)}</td>
    </>
  )
  return (
    <div className="space-y-3">
      {b.equilibree
        ? <p className="text-sm text-success" data-testid="gl-bal-ok">{t('gl.balanceOk')}</p>
        : <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{t('gl.balanceKo')}</p>}
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-left text-sm" data-testid="gl-balance">
          <thead>
            <tr className="text-muted"><th className={th} rowSpan={2}>{t('gl.account')}</th><th className={th} rowSpan={2}>{t('gl.label')}</th>
              <th className={`${th} text-center`} colSpan={2}>{t('gl.openingCols')}</th><th className={`${th} text-center`} colSpan={2}>{t('gl.movements')}</th><th className={`${th} text-center`} colSpan={2}>{t('gl.balanceCols')}</th></tr>
            <tr className="text-muted">{[0, 1, 2].map((i) => <Fragment key={i}><th className={`${th} text-right`}>{t('gl.debit')}</th><th className={`${th} text-right`}>{t('gl.credit')}</th></Fragment>)}</tr>
          </thead>
          <tbody>
            {byClass.map(([k, rows]) => (
              <Fragment key={k}>
                {rows.map((r) => (
                  <tr key={`${r.compte}-${r.auxiliaire ?? ''}`} className="border-t border-line hover:bg-bg/40">
                    <td className={`${td} num`}><button type="button" className="text-accent hover:underline" onClick={() => onOpen(r.compte, parAux ? r.auxiliaire : null)}>{r.compte}{r.auxiliaire ? ` · ${r.auxiliaire}` : ''}</button></td>
                    <td className={td}>{r.tiers || r.libelle}</td>{cells(r)}
                  </tr>
                ))}
                <tr className="border-t border-line bg-bg/40 font-semibold"><td className={td} colSpan={2}>{t('gl.classTotal', { k })}</td>{cells(b.classes.find((c) => c.classe === k) ?? {})}</tr>
              </Fragment>
            ))}
            <tr className="border-t-2 border-line text-base font-semibold"><td className={td} colSpan={2}>{t('gl.total')}</td>{cells(b.totaux)}</tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

function OdTab({ q, plan, chief, n3, run }: { q: { data?: OdRow[]; error: unknown; refetch: () => void }; plan: Compte[]; chief: boolean; n3: (v: number) => string; run: (fn: () => Promise<unknown>, ok: string) => Promise<boolean> }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(() => iso(new Date()))
  const [libelle, setLibelle] = useState('')
  const [piece, setPiece] = useState('')
  const [lines, setLines] = useState<Draft[]>([emptyLine(), emptyLine()])
  const [cancelId, setCancelId] = useState<number | null>(null)
  const [motif, setMotif] = useState('')
  const td_ = lines.reduce((s, l) => s + num(l.debit), 0)
  const tc_ = lines.reduce((s, l) => s + num(l.credit), 0)
  const balanced = td_ > 0 && Math.abs(td_ - tc_) < 0.0005
  const known = new Set(plan.map((c) => c.numero))
  const save = useMutation({
    mutationFn: () => api('/api/comptabilite/od', {
      method: 'POST',
      body: { date_ecriture: date, libelle: libelle.trim(), piece: piece.trim() || null,
        lignes: lines.filter((l) => l.compte && (num(l.debit) || num(l.credit))).map((l) => ({ compte: l.compte, auxiliaire: l.auxiliaire || null, libelle: l.libelle || null, debit: num(l.debit), credit: num(l.credit) })) },
    }),
  })
  const cancel = useMutation({ mutationFn: (id: number) => api(`/api/comptabilite/od/${id}/annuler`, { method: 'POST', body: { motif } }) })
  const set = (i: number, k: keyof Draft, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  if (q.error) return <QueryError error={q.error} onRetry={() => q.refetch()} />
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t('gl.odIntro')}</p>
      {chief && !open && <button type="button" className={primary} onClick={() => setOpen(true)}><Plus size={16} aria-hidden />{t('gl.odNew')}</button>}
      {open && (
        <section role="dialog" aria-label={t('gl.odNew')} className="space-y-3 rounded-xl border border-accent bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('gl.date')} htmlFor="od-date"><input id="od-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <Field label={t('gl.label')} htmlFor="od-lib"><input id="od-lib" value={libelle} onChange={(e) => setLibelle(e.target.value)} className={inputCls} /></Field>
            <Field label={t('gl.piece')} htmlFor="od-piece"><input id="od-piece" value={piece} onChange={(e) => setPiece(e.target.value)} className={inputCls} /></Field>
          </div>
          <table className="w-full text-left text-sm">
            <thead><tr className="text-muted"><th className={th}>{t('gl.account')}</th><th className={th}>{t('gl.aux')}</th><th className={th}>{t('gl.label')}</th><th className={`${th} text-right`}>{t('gl.debit')}</th><th className={`${th} text-right`}>{t('gl.credit')}</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td className="p-1"><input aria-label={`${t('gl.account')} ${i + 1}`} list="gl-plan" value={l.compte} onChange={(e) => set(i, 'compte', e.target.value.replace(/\D/g, ''))} className={`${inputCls} num ${l.compte && !known.has(l.compte) ? 'border-danger' : ''}`} /></td>
                  <td className="p-1"><input aria-label={`${t('gl.aux')} ${i + 1}`} value={l.auxiliaire} onChange={(e) => set(i, 'auxiliaire', e.target.value)} className={inputCls} /></td>
                  <td className="p-1"><input aria-label={`${t('gl.label')} ${i + 1}`} value={l.libelle} onChange={(e) => set(i, 'libelle', e.target.value)} className={inputCls} /></td>
                  <td className="p-1"><input aria-label={`${t('gl.debit')} ${i + 1}`} inputMode="decimal" value={l.debit} onChange={(e) => set(i, 'debit', e.target.value)} className={`${inputCls} num text-right`} /></td>
                  <td className="p-1"><input aria-label={`${t('gl.credit')} ${i + 1}`} inputMode="decimal" value={l.credit} onChange={(e) => set(i, 'credit', e.target.value)} className={`${inputCls} num text-right`} /></td>
                  <td className="p-1">{lines.length > 2 && <button type="button" aria-label={t('gl.removeLine')} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="text-muted hover:text-danger"><Trash2 size={16} /></button>}</td>
                </tr>
              ))}
              <tr className="font-semibold"><td colSpan={3} className="p-1"><button type="button" className={btn} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus size={14} aria-hidden />{t('gl.addLine')}</button></td>
                <td className="num p-1 text-right">{n3(td_)}</td><td className="num p-1 text-right">{n3(tc_)}</td><td /></tr>
            </tbody>
          </table>
          {!balanced && td_ + tc_ > 0 && <p className="text-sm text-danger" data-testid="od-gap">{t('gl.odGap', { gap: n3(Math.abs(td_ - tc_)) || '0' })}</p>}
          <div className="flex gap-3">
            <button type="button" className={primary} disabled={!balanced || libelle.trim().length < 3 || save.isPending}
              onClick={async () => { if (await run(() => save.mutateAsync(), t('gl.odSaved'))) { setOpen(false); setLibelle(''); setPiece(''); setLines([emptyLine(), emptyLine()]) } }}><Save size={16} aria-hidden />{t('common.save')}</button>
            <button type="button" className={btn} onClick={() => setOpen(false)}>{t('common.cancel')}</button>
          </div>
        </section>
      )}
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-left text-sm" data-testid="od-list">
          <thead><tr className="text-muted"><th className={th}>{t('gl.number')}</th><th className={th}>{t('gl.date')}</th><th className={th}>{t('gl.label')}</th><th className={th}>{t('gl.lines')}</th><th className={`${th} text-right`}>{t('gl.amount')}</th><th className={th} /></tr></thead>
          <tbody>
            {(q.data ?? []).length === 0 && <tr><td colSpan={6} className={`${td} text-muted`}>{t('gl.odNone')}</td></tr>}
            {(q.data ?? []).map((e) => (
              <tr key={e.id} className={`border-t border-line ${e.statut !== 'VALIDE' ? 'text-muted line-through' : ''}`}>
                <td className={`${td} num`}>{e.numero}</td><td className={`${td} num`}>{fmtDate(e.date_ecriture)}</td>
                <td className={td}>{e.libelle}{e.annule_motif ? <span className="no-underline"> ({e.annule_motif})</span> : null}</td>
                <td className={`${td} num`}>{(e.lignes ?? []).map((l) => `${l.compte} ${Number(l.debit) ? 'D' : 'C'}`).join(' · ')}</td>
                <td className={`${td} num text-right`}>{n3(Number(e.montant))}</td>
                <td className={td}>{chief && e.statut === 'VALIDE' && (cancelId === e.id
                  ? <span className="flex gap-2"><input aria-label={t('gl.reason')} placeholder={t('gl.reason')} value={motif} onChange={(x) => setMotif(x.target.value)} className={`${inputCls} py-1`} />
                    <button type="button" className="rounded-md bg-danger px-2 py-1 text-bg" disabled={motif.trim().length < 3} onClick={async () => { if (await run(() => cancel.mutateAsync(e.id), t('gl.odCancelled'))) { setCancelId(null); setMotif('') } }}>{t('gl.confirm')}</button>
                    <button type="button" aria-label={t('common.cancel')} onClick={() => setCancelId(null)}><X size={16} /></button></span>
                  : <button type="button" className="text-danger hover:underline" onClick={() => { setCancelId(e.id); setMotif('') }}>{t('gl.odCancel')}</button>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ChartTab({ plan, params, chief, run }: { plan: Compte[]; params?: Params; chief: boolean; run: (fn: () => Promise<unknown>, ok: string) => Promise<boolean> }) {
  const { t } = useT()
  const [filter, setFilter] = useState('')
  const [numero, setNumero] = useState('')
  const [libelle, setLibelle] = useState('')
  const [roles, setRoles] = useState<Record<string, string>>({})
  const [tres, setTres] = useState<Record<number, string>>({})
  const shown = plan.filter((c) => !filter || c.numero.startsWith(filter) || c.libelle.toLowerCase().includes(filter.toLowerCase()))
  const dirty = Object.keys(roles).length > 0 || Object.keys(tres).length > 0
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-label={t('gl.chart')} className="rounded-xl border border-line bg-surface p-5">
        <h2 className="mb-2 text-lg font-semibold">{t('gl.chart')}</h2>
        <input aria-label={t('gl.search')} placeholder={t('gl.search')} value={filter} onChange={(e) => setFilter(e.target.value)} className={`${inputCls} mb-3`} />
        {chief && (
          <div className="mb-3 flex gap-2">
            <input aria-label={t('gl.newNumber')} placeholder={t('gl.newNumber')} value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))} className={`${inputCls} num w-32`} />
            <input aria-label={t('gl.newLabel')} placeholder={t('gl.newLabel')} value={libelle} onChange={(e) => setLibelle(e.target.value)} className={inputCls} />
            <button type="button" className={primary} disabled={!numero || libelle.trim().length < 2}
              onClick={async () => { if (await run(() => api('/api/comptabilite/plan', { method: 'POST', body: { numero, libelle: libelle.trim() } }), t('gl.accountAdded'))) { setNumero(''); setLibelle('') } }}><Plus size={16} aria-hidden />{t('gl.add')}</button>
          </div>
        )}
        <div className="max-h-[32rem] overflow-y-auto">
          <table className="w-full text-left text-sm" data-testid="gl-chart"><tbody>
            {shown.map((c) => <tr key={c.numero} className={`border-t border-line ${c.actif ? '' : 'text-muted'}`}><td className={`${td} num`} style={{ paddingLeft: `${(c.numero.length - 2) * 8 + 8}px` }}>{c.numero}</td><td className={td}>{c.libelle}</td></tr>)}
          </tbody></table>
        </div>
      </section>
      <section aria-label={t('gl.posting')} className="rounded-xl border border-line bg-surface p-5">
        <h2 className="mb-1 text-lg font-semibold">{t('gl.posting')}</h2>
        <p className="mb-3 text-sm text-muted">{t('gl.postingHint')}</p>
        {!params ? <p className="text-muted">{t('common.loading')}</p> : (
          <>
            <table className="w-full text-left text-sm" data-testid="gl-roles"><tbody>
              {params.roles.map((r) => (
                <tr key={r.role} className="border-t border-line">
                  <td className={td}>{t(`gl.role.${r.role}`, { defaultValue: r.libelle })}</td>
                  <td className="w-32 p-1"><input aria-label={r.libelle} list="gl-plan" disabled={!chief} value={roles[r.role] ?? r.numero} onChange={(e) => setRoles((m) => ({ ...m, [r.role]: e.target.value.replace(/\D/g, '') }))} className={`${inputCls} num py-1`} /></td>
                </tr>
              ))}
              {params.tresorerie.map((c) => (
                <tr key={`t${c.id}`} className="border-t border-line">
                  <td className={td}>{c.nom} <span className="text-muted">({c.type === 'CAISSE' ? t('gl.cash') : t('gl.bank')})</span></td>
                  <td className="w-32 p-1"><input aria-label={c.nom} list="gl-plan" disabled={!chief} placeholder={c.type === 'CAISSE' ? '541' : '532'} value={tres[c.id] ?? c.compte_comptable ?? ''} onChange={(e) => setTres((m) => ({ ...m, [c.id]: e.target.value.replace(/\D/g, '') }))} className={`${inputCls} num py-1`} /></td>
                </tr>
              ))}
            </tbody></table>
            {chief && (
              <button type="button" className={`${primary} mt-3`} disabled={!dirty}
                onClick={async () => { if (await run(() => api('/api/comptabilite/parametres', { method: 'PUT', body: { roles, tresorerie: tres } }), t('gl.postingSaved'))) { setRoles({}); setTres({}) } }}><Save size={16} aria-hidden />{t('common.save')}</button>
            )}
          </>
        )}
      </section>
    </div>
  )
}
