import { Flash } from '../../components/Flash'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, FileText, Moon, Pause, Play, RefreshCw, Sun, CheckCircle2, Lock } from 'lucide-react'
import { useAuth } from '../../auth/authContext'
import { Field, inputCls } from '../../components/Field'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { StatusBadge } from '../../components/StatusBadge'
import { chooseLang } from '../../lib/lang'
import { LANGS, LANG_LABEL, useT } from '../../i18n'
import { api, openDocument } from '../../lib/api'
import { LogoutButton } from '../../components/ConfirmLogout'
import { useTheme } from '../../lib/themeContext'
import { fmtDate, businessTimeMs, fmtTime } from '../../lib/format'
import { printText } from '../../lib/print'
import { enqueue, flushQueue, isNetworkError, loadQueue, newActionId, withQueued, type Queued } from './offlineQueue'

type RawOp = { id: number; of_id: number; ordre: number; operation_nom?: string; nom?: string; statut: string; debut?: string | null; duree_reelle?: number | null; machine_nom?: string | null; operateur_ids?: string; operateurs_noms?: string; pause_debut?: string | null; pause_secondes?: number | null; waiting?: boolean }
type Of = { id: number; numero: string; produit_nom?: string; quantite?: number; priorite?: string; date_echeance?: string | null; statut: string; operations?: RawOp[] }
type Op = { id: number; ofId: number; ofNumero: string; produit: string; priorite: string; echeance?: string | null; quantite?: number; ordre: number; nom: string; statut: string; debut?: string | null; machine?: string | null; ids: number[]; names: string; blockedBy?: string; unapproved: boolean; pause: Pause; /** Done offline, not sent yet. */ waiting?: boolean }
/** A task late by two days or more reads in days, not in a large number of hours. */
function alertText(t: (k: string, p?: Record<string, string | number>) => string, type: string, params: Record<string, string | number>) {
  const hours = Number(params.hours)
  return type === 'SCHEDULE_OVERDUE' && hours >= 48 ? t('opd.alert.SCHEDULE_OVERDUE_DAYS', { ...params, days: Math.floor(hours / 24) }) : t(`opd.alert.${type}`, params)
}
type Alert = { type: string; severity: string; message: string; params?: Record<string, string | number>; task_numero?: string }
type Material = { name: string; unit: string; needed: string; available: string; status: string }
type Pause = { since: number | null; total: number }

const MANAGERS = ['ADMIN', 'MANAGER', 'CHEF_ATELIER', 'SUPERVISOR']
const REFRESH_MS = 30_000
const big = 'min-h-16 min-w-32 [&>svg]:shrink-0 rounded-xl px-6 text-xl font-semibold disabled:opacity-60 active:scale-[0.98]'
const pad = (n: number) => String(n).padStart(2, '0')
const hms = (secs: number) => `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`
const hm = (iso: string) => fmtTime(iso)

function normalize(ofs: Of[]): Op[] {
  const out: Op[] = []
  for (const of of ofs) {
    if (of.statut === 'COMPLETED' || of.statut === 'CANCELLED') continue
    const ops = [...(of.operations ?? [])].sort((a, b) => a.ordre - b.ordre || a.id - b.id)
    ops.forEach((o, i) => {
      const prev = i > 0 ? ops[i - 1] : null
      const prevOk = !prev || prev.statut === 'IN_PROGRESS' || prev.statut === 'COMPLETED'
      out.push({
        id: o.id, ofId: of.id, ofNumero: of.numero, produit: of.produit_nom ?? '', priorite: of.priorite ?? 'NORMAL', echeance: of.date_echeance, quantite: of.quantite,
        ordre: o.ordre, nom: o.nom ?? o.operation_nom ?? '', statut: o.statut, debut: o.debut, machine: o.machine_nom,
        unapproved: of.statut === 'DRAFT',
        ids: (o.operateur_ids ?? '').split(',').filter(Boolean).map(Number), names: o.operateurs_noms ?? '',
        blockedBy: o.statut === 'PENDING' && !prevOk ? (prev!.nom ?? prev!.operation_nom) : undefined,
        // Pauses are kept on the server: they survive a reload and are left out of the duration
        pause: { since: o.pause_debut ? businessTimeMs(o.pause_debut) : null, total: Number(o.pause_secondes ?? 0) * 1000 },
        waiting: o.waiting,
      })
    })
  }
  return out
}

const RANK: Record<string, number> = { URGENT: 0, URGENTE: 0, HAUTE: 1, NORMAL: 2, BASSE: 3 }
/** The job to do next comes first: one that can start now, then priority, due date (none last) and order of work. */
const nextFirst = (a: Op, b: Op) =>
  Number(!!a.blockedBy) - Number(!!b.blockedBy)
  || (RANK[a.priorite] ?? 2) - (RANK[b.priorite] ?? 2)
  || (a.echeance || '9999').localeCompare(b.echeance || '9999')
  || a.ofId - b.ofId || a.ordre - b.ordre

/** Elapsed time since `start`, minus pauses; re-renders every second. */
function useElapsedSecs(start: string | null | undefined, pause: Pause | undefined) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(h)
  }, [])
  if (!start) return 0
  const paused = (pause?.total ?? 0) + (pause?.since ? now - pause.since : 0)
  const t0 = businessTimeMs(start)
  return Number.isNaN(t0) ? 0 : Math.max(0, Math.floor((now - t0 - paused) / 1000))
}

function Header({ shiftStart, onEndShift, onLogout }: { shiftStart?: string; onEndShift: () => void; onLogout: () => void }) {
  const { t, i18n } = useT()
  const { session } = useAuth()
  const { resolved, setTheme } = useTheme()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const h = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(h)
  }, [])
  const name = [session?.prenom, session?.nom].filter(Boolean).join(' ')
  const elapsed = shiftStart && !Number.isNaN(businessTimeMs(shiftStart)) ? Math.max(0, Math.floor((now.getTime() - businessTimeMs(shiftStart)) / 1000)) : null
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
      <div className="min-w-0 flex-1 max-sm:basis-full">
        <p className="truncate text-xl font-bold">{t('opd.hello', { name: name || '—' })}</p>
        <p className="text-sm text-muted">
          {shiftStart && elapsed !== null ? <>{t('opd.shiftSince', { time: hm(shiftStart) })} · <span className="font-mono text-fg">{hms(elapsed)}</span></> : t('opd.noShift')}
        </p>
      </div>
      <span className="font-mono text-2xl font-semibold tabular-nums">{now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
      <div role="group" aria-label={t('common.language')} className="flex overflow-hidden rounded-lg border border-line">
        {LANGS.map((l) => (
          <button key={l} type="button" aria-pressed={i18n.language === l} onClick={() => chooseLang(l)} className={`min-h-11 px-4 text-sm font-semibold ${i18n.language === l ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}><span lang={l}>{LANG_LABEL[l]}</span></button>
        ))}
      </div>
      <button type="button" onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')} aria-label={resolved === 'dark' ? t('common.theme.dark') : t('common.theme.light')} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line text-muted hover:text-fg">
        {resolved === 'dark' ? <Moon size={20} /> : <Sun size={20} />}
      </button>
      <button type="button" onClick={onEndShift} className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold hover:border-accent">{t('opd.endShift')}</button>
      <LogoutButton onLogout={onLogout} size={20} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line text-muted hover:text-fg" />
    </header>
  )
}

/** What the operator would otherwise walk to the office for: drawing number, instructions and materials. */
function OrderDetails({ ofId, name }: { ofId: number; name: string }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const q = useQuery({ queryKey: ['opd', 'of', ofId], enabled: open, queryFn: () => api<{ numero?: string; produit_nom?: string | null; quantite?: number | string; date_echeance?: string | null; operations?: { ordre?: number; operation_nom?: string; machine_nom?: string | null }[]; plan_numero?: string | null; atelier?: string | null; notes?: string | null; bom?: { materiau_id: number; materiau_nom?: string; quantite_requise?: number | string; unite?: string }[] }>(`/api/of/${ofId}`) })
  // Drawings and instructions the office chose to show here. A failure must not hide the rest of the details.
  const plans = useQuery({ queryKey: ['opd', 'plans', ofId], enabled: open, retry: false, queryFn: () => api<{ id: number; filename: string }[]>(`/api/of/${ofId}/plans`) })
  const files = Array.isArray(plans.data) ? plans.data : []
  const [fileErr, setFileErr] = useState('')
  const d = q.data
  const [blocked, setBlocked] = useState(false)
  // The paper sheet for the bench: what to make, how, and with what. No prices.
  function print() {
    if (!d) return
    const line = (label: string, v: unknown) => (v ? `${label} : ${v}` : '')
    const body = [
      line(t('opd.sheet.product'), d.produit_nom), line(t('opd.sheet.quantity'), d.quantite), line(t('opd.sheet.due'), d.date_echeance ? fmtDate(d.date_echeance) : ''),
      line(t('wf.plan'), d.plan_numero), line(t('wo.workshop'), d.atelier), d.notes ? `\n${d.notes}` : '',
      d.operations?.length ? `\n${t('opd.sheet.operations')}\n${d.operations.map((o, i) => `${o.ordre ?? i + 1}. ${o.operation_nom ?? ''}${o.machine_nom ? ` (${o.machine_nom})` : ''}   [  ]`).join('\n')}` : '',
      d.bom?.length ? `\n${t('opd.sheet.materials')}\n${d.bom.map((b) => `- ${b.materiau_nom} : ${b.quantite_requise} ${b.unite ?? ''}`).join('\n')}` : '',
    ].filter(Boolean).join('\n')
    setBlocked(!printText(`${t('opd.sheet.title')} ${d.numero ?? ''}`.trim(), [`${t('opd.sheet.title')} ${d.numero ?? ''}`.trim()], body))
  }
  return (
    <div className="mt-3">
      <button type="button" aria-expanded={open} aria-label={t('opd.detailsOf', { name })} onClick={() => setOpen(!open)} className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold hover:border-accent">{t('opd.details')}</button>
      {open && (
        <div className="mt-2 space-y-2 rounded-xl bg-surface-2 p-4">
          {q.isLoading && <p className="text-muted">{t('common.loading')}</p>}
          {q.error && <p role="alert" className="text-danger">{(q.error as Error).message}</p>}
          {d && (
            <>
              {d.plan_numero && <p><span className="text-muted">{t('wf.plan')} : </span><strong className="font-mono">{d.plan_numero}</strong></p>}
              {files.map((f) => (
                <button key={f.id} type="button" onClick={() => { setFileErr(''); openDocument(`/api/of/${ofId}/plans/${f.id}/download`).catch((x) => setFileErr((x as Error).message)) }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-accent bg-surface px-4 py-2 text-start font-semibold text-accent"><FileText size={20} aria-hidden className="shrink-0" /><span className="min-w-0 break-words">{f.filename}</span></button>
              ))}
              {(fileErr || plans.error) && <p role="alert" className="text-danger">{fileErr || t('opd.plansError')}</p>}
              {d.atelier && <p><span className="text-muted">{t('wo.workshop')} : </span>{d.atelier}</p>}
              {d.notes && <p className="whitespace-pre-line">{d.notes}</p>}
              {!!d.bom?.length && <ul className="list-disc ps-5">{d.bom.map((b) => <li key={b.materiau_id}>{b.materiau_nom} — <span className="num">{b.quantite_requise} {b.unite}</span></li>)}</ul>}
              {!d.plan_numero && !d.atelier && !d.notes && !d.bom?.length && files.length === 0 && <p className="text-muted">{t('opd.noDetails')}</p>}
              <button type="button" onClick={print} className="min-h-11 rounded-lg border border-line bg-surface px-4 text-sm font-semibold hover:border-accent">{t('opd.sheet.print')}</button>
              {blocked && <p role="alert" className="text-danger">{t('receivables.print.blocked')}</p>}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function OpCard({ op, canAct, pause, busy, onStart, onFinish, onPause, onResume, onReport }: {
  op: Op; canAct: boolean; pause?: Pause; busy: boolean
  onStart: () => void; onFinish: (body: { statut: string; duree_reelle: number; quantite_rebut?: number; notes?: string }, rejected: number) => void; onPause: () => void; onResume: () => void; onReport: () => void
}) {
  const { t } = useT()
  const [confirming, setConfirming] = useState(false)
  const [dur, setDur] = useState('')
  const [notes, setNotes] = useState('')
  const [bad, setBad] = useState('')
  const [err, setErr] = useState('')
  const active = op.statut === 'IN_PROGRESS'
  const elapsed = useElapsedSecs(active ? op.debut : null, pause)
  const paused = !!pause?.since
  const names = op.names
  const openFinish = () => { setDur(String(Math.max(1, Math.round(elapsed / 60)))); setNotes(''); setBad(''); setErr(''); setConfirming(true) }
  const confirm = () => {
    const n = Number(dur)
    if (!Number.isFinite(n) || n < 1) return setErr(t('opd.durationInvalid'))
    const rejected = bad.trim() === '' ? 0 : Number(bad.replace(',', '.'))
    if (!Number.isFinite(rejected) || rejected < 0 || (op.quantite != null && rejected > Number(op.quantite))) return setErr(t('opd.rejectedInvalid'))
    // Kept with the operation, in French like the other shop-floor records.
    onFinish({ statut: 'COMPLETED', duree_reelle: Math.round(n), ...(rejected > 0 ? { quantite_rebut: rejected } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}) }, rejected)
  }
  const tone = op.priorite === 'URGENTE' || op.priorite === 'URGENT' ? 'border-danger' : op.priorite === 'HAUTE' ? 'border-warning' : 'border-line'
  return (
    <article className={`rounded-2xl border-2 bg-surface p-4 ${tone} ${canAct ? '' : 'opacity-70'}`} aria-label={op.nom}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-mono font-semibold">{op.ofNumero}</span>
        <span className="text-muted">{op.produit}</span>
        <StatusBadge kind="opd" value={op.priorite} />
        {op.echeance && <span className="text-muted">{t('opd.due', { date: fmtDate(op.echeance) })}</span>}
        {op.quantite != null && <span className="text-muted">{t('opd.qty', { n: op.quantite })}</span>}
        {op.waiting && <span className="rounded-full bg-warning-bg px-2.5 py-0.5 font-semibold text-warning">{t('opd.offline.waiting')}</span>}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-2xl font-bold">{op.nom}</h3>
          {op.machine && <p className="text-muted">{t('opd.machine', { name: op.machine })}</p>}
          {!canAct && op.names && <p className="text-sm text-muted">{t('opd.assignee', { names })}</p>}
          {active && op.debut && (
            <p className="mt-1 flex items-center gap-2 font-mono text-3xl font-semibold tabular-nums" aria-label={paused ? t('opd.paused') : undefined}>
              {hms(elapsed)} {paused && <StatusBadge kind="opd" value="PAUSED" />}
            </p>
          )}
          {op.unapproved && op.statut === 'PENDING' && <p className="mt-1 flex items-center gap-1 text-warning"><Lock size={16} aria-hidden />{t('opd.unapproved')}</p>}
          {op.blockedBy && <p className="mt-1 flex items-center gap-1 text-warning"><Lock size={16} aria-hidden />{t('opd.waits', { name: op.blockedBy })}</p>}
        </div>
        {canAct && !confirming && (
          <div className="flex w-full flex-wrap gap-3 sm:w-auto [&>button]:flex-1">
            {op.statut === 'PENDING' && !op.blockedBy && !op.unapproved && <button type="button" disabled={busy} onClick={onStart} className={`${big} flex items-center justify-center gap-2 bg-accent text-on-accent`}><Play size={22} aria-hidden />{t('opd.start')}</button>}
            {active && !paused && <button type="button" onClick={onPause} className={`${big} flex items-center justify-center gap-2 border border-line hover:border-accent`}><Pause size={22} aria-hidden />{t('opd.pause')}</button>}
            {active && paused && <button type="button" onClick={onResume} className={`${big} flex items-center justify-center gap-2 bg-accent text-on-accent`}><Play size={22} aria-hidden />{t('opd.resume')}</button>}
            {active && <button type="button" disabled={busy} onClick={openFinish} className={`${big} flex items-center justify-center gap-2 bg-success text-on-accent`}><CheckCircle2 size={22} aria-hidden />{t('opd.finish')}</button>}
            {op.statut !== 'COMPLETED' && <button type="button" onClick={onReport} aria-label={t('opd.problemOn', { name: op.nom })} className={`${big} flex items-center justify-center gap-2 border border-warning text-warning`}><AlertTriangle size={22} aria-hidden />{t('opd.problem')}</button>}
          </div>
        )}
      </div>
      <OrderDetails ofId={op.ofId} name={op.nom} />
      {confirming && (
        <div className="mt-4 space-y-3 rounded-xl bg-surface-2 p-4">
          <p className="text-lg font-semibold">{t('opd.finishTitle', { name: op.nom })}</p>
          <Field label={t('opd.duration')} htmlFor={`dur-${op.id}`}>
            <input id={`dur-${op.id}`} inputMode="numeric" value={dur} onChange={(e) => setDur(e.target.value)} className={`${inputCls} h-16 text-3xl font-semibold`} />
            <p className="mt-1 text-sm text-muted">{t('opd.durationHint')}</p>
          </Field>
          <Field label={t('opd.rejectedQty')} htmlFor={`bad-${op.id}`}>
            <input id={`bad-${op.id}`} inputMode="decimal" value={bad} onChange={(e) => setBad(e.target.value)} placeholder="0" className={`${inputCls} h-14 text-2xl`} />
          </Field>
          <Field label={t('opd.notes')} htmlFor={`notes-${op.id}`}>
            <textarea id={`notes-${op.id}`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${inputCls} text-lg`} />
          </Field>
          {err && <p className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={confirm} className={`${big} bg-success text-on-accent`}>{t('opd.confirmFinish')}</button>
            <button type="button" onClick={() => setConfirming(false)} className={`${big} border border-line`}>{t('opd.cancel')}</button>
          </div>
        </div>
      )}
    </article>
  )
}

function ReportPanel({ ofs, about, rejected = 0, operatorId, onClose, onDone }: { ofs: Op[]; about?: Op; rejected?: number; operatorId: number | null; onClose: () => void; onDone: (msg: string) => void }) {
  const { t } = useT()
  const TYPES = ['ISSUE', 'HELP', 'REQUEST', 'NC'] as const
  const [type, setType] = useState<(typeof TYPES)[number]>(rejected ? 'NC' : 'ISSUE')
  // Opened from a job: the message starts with it and the non-conformity has its order chosen.
  const [message, setMessage] = useState(about ? `${about.ofNumero} · ${about.nom} : ` : '')
  const [defect, setDefect] = useState('')
  const [descr, setDescr] = useState(rejected && about ? `${rejected} pièce(s) rebutée(s) à l'opération ${about.nom}` : '')
  const [gravite, setGravite] = useState('MINEURE')
  const ofOptions = useMemo(() => {
    const seen = new Map<number, string>()
    for (const o of ofs) if (!seen.has(o.ofId)) seen.set(o.ofId, `${o.ofNumero} · ${o.produit}`)
    return [...seen].map(([value, label]) => ({ value, label }))
  }, [ofs])
  const [ofId, setOfId] = useState<number | null>(() => about?.ofId ?? (ofs.find((o) => o.statut === 'IN_PROGRESS') ?? ofs[0])?.ofId ?? null)
  const [err, setErr] = useState('')
  const send = useMutation({
    mutationFn: () =>
      type === 'NC'
        ? api('/api/qualite/nc', { method: 'POST', body: { type_defaut: defect.trim(), ...(descr.trim() ? { description: descr.trim() } : {}), gravite, ...(ofId ? { of_id: ofId } : {}) } })
        : api(`/api/dashboard/operator/${operatorId ?? 0}/message`, { method: 'POST', body: { type, message: message.trim() } }),
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (type === 'NC' ? !defect.trim() : !message.trim()) return setErr(t(type === 'NC' ? 'opd.ncDefectRequired' : 'opd.messageRequired'))
    try { await send.mutateAsync(); onDone(t(type === 'NC' ? 'opd.sentNc' : 'opd.sentMessage')) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border-2 border-line bg-surface p-4" aria-label={t('opd.report')}>
      <div role="radiogroup" aria-label={t('opd.reportType')} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {TYPES.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={type === v} onClick={() => setType(v)} className={`min-h-14 rounded-xl border-2 px-3 text-base font-semibold ${type === v ? 'border-accent bg-accent-bg text-accent' : 'border-line text-muted hover:border-accent'}`}>{t(`opd.type.${v}`)}</button>
        ))}
      </div>
      {type === 'NC' ? (
        <>
          <Field label={t('opd.ncOf')} htmlFor="opd-of"><SmartSelect id="opd-of" options={ofOptions} value={ofId} onChange={(v) => setOfId(v as number | null)} placeholder={t('opd.pickOf')} clearable /></Field>
          <Field label={t('opd.ncDefect')} htmlFor="opd-defect"><input id="opd-defect" value={defect} onChange={(e) => setDefect(e.target.value)} className={`${inputCls} h-14 text-lg`} /></Field>
          <Field label={t('opd.ncSeverity')} htmlFor="opd-sev">
            <SmartSelect id="opd-sev" options={['MINEURE', 'MAJEURE', 'CRITIQUE'].map((v) => ({ value: v, label: t(`opd.sev.${v}`) }))} value={gravite} onChange={(v) => setGravite(String(v ?? 'MINEURE'))} />
          </Field>
          <Field label={t('opd.ncDescription')} htmlFor="opd-descr"><textarea id="opd-descr" rows={2} value={descr} onChange={(e) => setDescr(e.target.value)} className={`${inputCls} text-lg`} /></Field>
        </>
      ) : (
        <Field label={t('opd.message')} htmlFor="opd-msg"><textarea id="opd-msg" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className={`${inputCls} text-lg`} /></Field>
      )}
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={send.isPending} className={`${big} bg-accent text-on-accent`}>{t('opd.send')}</button>
        <button type="button" onClick={onClose} className={`${big} border border-line`}>{t('opd.close')}</button>
      </div>
    </form>
  )
}

export function OperatorPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { session, signOut } = useAuth()
  const role = session?.role ?? ''
  const restricted = !MANAGERS.includes(role)
  const operatorId = session?.operateur_id ? Number(session.operateur_id) || null : null
  const [reporting, setReporting] = useState(false)
  const [about, setAbout] = useState<Op>()
  const [scrap, setScrap] = useState(0)
  const report = (op: Op, rejected = 0) => { setAbout(op); setScrap(rejected); setReporting(true) }
  const [endAsk, setEndAsk] = useState(false)
  const [notice, setNotice] = useState('')
  const [err, setErr] = useState('')
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const flash = (m: string) => { setNotice(m); clearTimeout(noticeTimer.current); noticeTimer.current = setTimeout(() => setNotice(''), 4000) }
  useEffect(() => () => clearTimeout(noticeTimer.current), [])

  const shift = useQuery({ queryKey: ['opd', 'shift'], queryFn: () => api<{ start_time?: string }>('/api/shifts/start', { method: 'POST' }), retry: false, staleTime: Infinity })
  useEffect(() => {
    const h = setInterval(() => { void api('/api/shifts/ping', { method: 'POST', idempotencyKey: false }).catch(() => {}) }, 60_000)
    return () => clearInterval(h)
  }, [])
  const ofsQ = useQuery({ queryKey: ['opd', 'ofs'], queryFn: () => api<Of[]>('/api/of', { params: { limit: 200 } }), refetchInterval: REFRESH_MS })
  const alertsQ = useQuery({ queryKey: ['opd', 'alerts', operatorId], enabled: !!operatorId, refetchInterval: REFRESH_MS, queryFn: () => api<{ alerts: Alert[] }>(`/api/dashboard/operator/${operatorId}/alerts`) })
  const matsQ = useQuery({ queryKey: ['opd', 'materials', operatorId], enabled: !!operatorId, refetchInterval: REFRESH_MS, queryFn: () => api<{ current_task: string | null; materials: Material[] }>(`/api/dashboard/operator/${operatorId}/material-status`) })

  const [queue, setQueue] = useState(loadQueue)
  const queued = queue.length
  const all = useMemo(() => normalize(withQueued(ofsQ.data ?? [], queue)), [ofsQ.data, queue])
  const mine = (o: Op) => !restricted || (operatorId != null && o.ids.includes(operatorId))
  const ops = all.filter(mine)
  const active = ops.filter((o) => o.statut === 'IN_PROGRESS')
  const pending = ops.filter((o) => o.statut === 'PENDING').sort(nextFirst)
  const done = ops.filter((o) => o.statut === 'COMPLETED')
  const pct = ops.length ? Math.round((done.length / ops.length) * 100) : null

  const refresh = () => qc.invalidateQueries({ queryKey: ['opd'] })
  // The id is the same on every attempt, so an action whose answer was lost is not carried out twice. The age (not the
  // phone's clock, which may be wrong) tells the server when it was really done.
  const sendQueued = (q: Queued) => api(q.path, { method: q.method, params: { action: q.id }, body: { ...q.body, differe_secondes: Math.round((Date.now() - q.at) / 1000) } })
  const syncQueue = async () => {
    if (loadQueue().length === 0) return
    const r = await flushQueue(sendQueued)
    if (r.sent) flash(t('opd.offline.synced', { n: r.sent }))
    if (r.refused.length) setErr(t('opd.offline.dropped', { msg: r.refused[0] }))
    else if (r.stopped) setErr(t('opd.offline.stopped', { msg: r.stopped }))
    // The cards show the waiting actions until the list itself has them
    if (r.sent || r.refused.length) await refresh()
    setQueue(loadQueue())
  }
  useEffect(() => {
    // Flush what a previous session left queued (a microtask later: the flush updates state once the network answers)
    queueMicrotask(() => void syncQueue())
    window.addEventListener('online', syncQueue)
    const h = setInterval(() => void syncQueue(), REFRESH_MS)
    return () => { window.removeEventListener('online', syncQueue); clearInterval(h) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const update = useMutation({
    networkMode: 'always',   // offline too: otherwise the action is held in memory and lost with the page
    mutationFn: async ({ op, body }: { op: Op; body: Record<string, unknown> }) => {
      const path = `/api/of/${op.ofId}/operations/${op.id}`
      // Never send a new action ahead of older ones still waiting: order matters (start before finish)
      const id = newActionId()
      const behind = loadQueue().length > 0
      if (!behind) {
        try { return await api(path, { method: 'PUT', params: { action: id }, body }) } catch (e) { if (!isNetworkError(e)) throw e }
      }
      setQueue(enqueue({ id, path, method: 'PUT', body }))
      if (behind) void syncQueue()
      return { queued: true }
    },
    onSuccess: (d, v) => {
      setErr('')
      if ((d as { queued?: boolean } | undefined)?.queued) return flash(t('opd.offline.queued'))
      if (v.body.statut) flash(t(v.body.statut === 'COMPLETED' ? 'opd.finished' : 'opd.started'))
      void refresh()
    },
    onError: (e) => setErr((e as Error).message),
  })
  const endShift = useMutation({
    networkMode: 'always',
    mutationFn: () => api('/api/shifts/end', { method: 'POST' }),
    onSettled: () => signOut(),
  })
  // My operations still counting time: left as they are, they would run all night.
  const running = active.filter((o) => !o.pause.since && operatorId != null && o.ids.includes(operatorId))
  const pauseAndEnd = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      // Sent directly, never queued: a pause recorded at tomorrow's sync would count the night.
      if (loadQueue().length > 0) throw new Error(t('opd.endShiftSyncFirst'))
      for (const o of running) await api(`/api/of/${o.ofId}/operations/${o.id}`, { method: 'PUT', body: { pause: true } })
    },
    onSuccess: () => endShift.mutate(),
    onError: (e) => { setErr(isNetworkError(e) ? t('opd.endShiftSyncFirst') : (e as Error).message); void refresh() },
  })
  const pause = (op: Op) => update.mutate({ op, body: { pause: true } })
  const resume = (op: Op) => update.mutate({ op, body: { pause: false } })

  const card = (op: Op) => (
    <OpCard key={op.id} op={op} canAct={mine(op)} pause={op.pause} busy={update.isPending}
      onStart={() => update.mutate({ op, body: { statut: 'IN_PROGRESS' } })}
      onFinish={(body, rejected) => { update.mutate({ op, body }); if (rejected > 0) report(op, rejected) }}
      onPause={() => pause(op)} onResume={() => resume(op)} onReport={() => report(op)} />
  )
  const section = (key: string, list: Op[]) => list.length > 0 && (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">{t(`opd.section.${key}`)} ({list.length})</h2>
      {list.map(card)}
    </section>
  )

  return (
    <div className="flex min-h-full flex-col bg-bg text-fg" data-testid="operator-root">
      <Header shiftStart={shift.data?.start_time} onEndShift={() => setEndAsk(true)} onLogout={signOut} />
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 p-4">
        {endAsk && (
          <div className="space-y-3 rounded-2xl border-2 border-warning bg-warning-bg p-4">
            <p className="text-lg font-semibold">{t('opd.endShiftAsk')}</p>
            {running.length > 0 && (
              <div>
                <p className="font-semibold">{t('opd.endShiftRunning')}</p>
                <ul className="my-1 list-inside list-disc text-lg">
                  {running.map((o) => <li key={o.id}><span className="font-mono">{o.ofNumero}</span> · {o.nom}{o.ids.length > 1 ? ` (${o.names})` : ''}</li>)}
                </ul>
                <p className="text-sm text-muted">{t('opd.endShiftHint')}</p>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {running.length > 0 && <button type="button" disabled={pauseAndEnd.isPending || endShift.isPending} onClick={() => pauseAndEnd.mutate()} className={`${big} bg-accent text-on-accent`}>{t('opd.endShiftPause')}</button>}
              <button type="button" disabled={pauseAndEnd.isPending || endShift.isPending} onClick={() => endShift.mutate()} className={`${big} ${running.length > 0 ? 'border border-danger bg-surface text-danger' : 'bg-danger text-on-accent'}`}>{t(running.length > 0 ? 'opd.endShiftLeave' : 'opd.endShiftOk')}</button>
              <button type="button" onClick={() => setEndAsk(false)} className={`${big} border border-line bg-surface`}>{t('opd.cancel')}</button>
            </div>
          </div>
        )}
        {queued > 0 && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-warning bg-warning-bg px-4 py-3 text-lg font-medium text-warning">
            <span>{t('opd.offline.pending', { n: queued })}</span>
            <button type="button" onClick={() => void syncQueue()} className="min-h-12 rounded-lg border border-warning px-4 font-semibold">{t('opd.offline.sync')}</button>
          </div>
        )}
        {/* Fixed at the bottom: seen wherever the operator tapped. */}
        <div className="pointer-events-none fixed inset-x-4 bottom-4 z-40 space-y-2">
          <Flash text={notice} className="mx-auto" />
          {err && <p role="alert" className="pointer-events-auto mx-auto max-w-xl rounded-xl border border-danger bg-danger-bg px-4 py-3 text-lg font-medium text-danger shadow-xl">{err}</p>}
        </div>

        {restricted && !operatorId && <p className="rounded-xl bg-warning-bg px-4 py-3 text-warning">{t('opd.notLinked')}</p>}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([['active', active.length], ['pending', pending.length], ['done', done.length], ['perf', pct == null ? '—' : `${pct} %`]] as const).map(([k, v]) => (
            <div key={k} className="rounded-2xl border border-line bg-surface p-4 text-center">
              <p className="text-4xl font-bold tabular-nums">{v}</p>
              <p className="text-sm text-muted">{t(`opd.kpi.${k}`)}</p>
            </div>
          ))}
        </div>

        <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-5">
            {ofsQ.error ? <QueryError error={ofsQ.error} onRetry={() => ofsQ.refetch()} /> : ofsQ.isLoading ? <p className="text-muted">{t('common.loading')}</p> : (
              <>
                {section('active', active)}
                {section('pending', pending)}
                {active.length + pending.length === 0 && <p className="rounded-2xl border border-line bg-surface p-8 text-center text-lg text-muted">{t('opd.empty')}</p>}
                {section('done', done)}
              </>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => { setAbout(undefined); setScrap(0); setReporting((r) => !r) }} className={`${big} flex items-center justify-center gap-2 border-2 border-warning text-warning`}><AlertTriangle size={22} aria-hidden />{t('opd.report')}</button>
              <button type="button" onClick={() => void refresh()} className={`${big} flex items-center justify-center gap-2 border border-line`}><RefreshCw size={20} aria-hidden />{t('opd.refresh')}</button>
              <span className="text-sm text-muted">{t('opd.autoRefresh')}</span>
            </div>
            {reporting && <div ref={(el) => el?.scrollIntoView?.({ block: 'nearest' })} key={`${about?.id ?? 'any'}-${scrap}`}><ReportPanel ofs={ops} about={about} rejected={scrap} operatorId={operatorId} onClose={() => setReporting(false)} onDone={(m) => { setReporting(false); flash(m) }} /></div>}
          </div>

          {operatorId != null && (
            <aside className="space-y-5">
              <section className="rounded-2xl border border-line bg-surface p-4">
                <h2 className="mb-3 font-semibold">{t('opd.alerts')}</h2>
                {(alertsQ.data?.alerts ?? []).length === 0 ? <p className="text-muted">{t('opd.noAlerts')}</p> : (
                  <ul className="space-y-2">
                    {alertsQ.data!.alerts.map((a, i) => (
                      <li key={i} className="flex items-start gap-2"><StatusBadge kind="opd" value={a.severity} /><span>{a.params ? alertText((k, p) => t(k, p ?? {}), a.type, a.params) : a.message}</span></li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="rounded-2xl border border-line bg-surface p-4">
                <h2 className="mb-1 font-semibold">{t('opd.materials')}</h2>
                {matsQ.data?.current_task && <p className="mb-3 font-mono text-sm text-muted">{matsQ.data.current_task}</p>}
                {(matsQ.data?.materials ?? []).length === 0 ? <p className="text-muted">{t('opd.noMaterials')}</p> : (
                  <ul className="space-y-2">
                    {matsQ.data!.materials.map((m, i) => (
                      <li key={i} className="flex items-center justify-between gap-2">
                        <span><span className="font-medium">{m.name}</span><br /><span className="text-sm text-muted">{t('opd.matNeeded', { n: m.needed, unit: m.unit })} · {t('opd.matAvailable', { n: m.available })}</span></span>
                        <StatusBadge kind="opd" value={m.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </aside>
          )}
        </div>
      </main>
    </div>
  )
}
