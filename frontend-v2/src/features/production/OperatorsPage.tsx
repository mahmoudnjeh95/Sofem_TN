import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useConfirm } from '../../components/confirmContext'
import { DateInput } from '../../components/DateInput'
import { isoToday } from '../../lib/dates'
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { StatusBadge } from '../../components/StatusBadge'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { api, getSession } from '../../lib/api'
import { optionsFrom } from '../../lib/options'
import { fmtDate } from '../../lib/format'

type Op = { id: number; nom: string; prenom: string; specialite?: string | null; role?: string | null; telephone?: string | null; email?: string | null; taux_horaire?: number; taux_piece?: number; type_taux?: string | null; statut?: string | null; actif?: boolean; user_id?: number | null; user_role?: string | null; /** Closed shop-floor login, when no other is open. */ compte_ferme?: string | null; operations_recentes?: { operation_nom: string; statut?: string; of_numero?: string; debut?: string | null }[] }
type Saved = { id?: number; comptes_fermes?: string[]; comptes_ouverts?: string[]; compte_ferme?: string | null }
type F = { prenom: string; nom: string; specialite: string; role: string; tel: string; email: string; type: string; hourly: string; piece: string; statut: string }
const ROLES = ['OPERATEUR', 'TECHNICIEN', 'CHEF_ATELIER', 'RESPONSABLE']
const STATUSES = ['ACTIF', 'CONGE', 'INACTIF', 'RETRAITE', 'SUSPENDU']
const LEFT = ['INACTIF', 'RETRAITE', 'SUSPENDU']   // no longer works here: the shop-floor login is closed with it (on leave keeps it)
const RATES = ['HORAIRE', 'PIECE', 'BOTH']
const USER_ROLES = ['OPERATOR', 'SUPERVISOR', 'CHEF_ATELIER', 'MANAGER']
const FORM = 'opr-form'
const status = (o: Op) => o.statut ?? (o.actif === false ? 'INACTIF' : 'ACTIF')
const empty = (): F => ({ prenom: '', nom: '', specialite: '', role: 'OPERATEUR', tel: '', email: '', type: 'HORAIRE', hourly: '', piece: '', statut: 'ACTIF' })
const fromOp = (o: Op): F => ({ prenom: o.prenom, nom: o.nom, specialite: o.specialite ?? '', role: o.role ?? 'OPERATEUR', tel: o.telephone ?? '', email: o.email ?? '', type: o.type_taux ?? 'HORAIRE', hourly: o.taux_horaire ? String(o.taux_horaire) : '', piece: o.taux_piece ? String(o.taux_piece) : '', statut: status(o) })

/** What leaving does to the person's login: closed when it is a shop-floor account, left open for any other role. */
function useLoginNote() {
  const { t } = useT()
  return (o: Op) => (!o.user_id ? '' : o.user_role === 'OPERATOR' ? t('opr.loginWillClose') : t('opr.loginWillStay', { role: t(`opr.urole.${o.user_role}`, { defaultValue: o.user_role ?? '' }) }))
}

export function OperatorsPage() {
  const { t, i18n } = useT()
  const ask = useConfirm()
  const loginNote = useLoginNote()
  const qc = useQueryClient()
  // Everybody, also people on leave or gone (the pickers elsewhere share ['operateurs'], the active ones only)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['operateurs', 'tous'], queryFn: () => api<Op[]>('/api/operateurs', { params: { tous: true } }) })
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<Op | null>(null)
  const [f, setF] = useState<F>(empty())
  const [err, setErr] = useState('')
  const [reqErr, setReqErr] = useState('')
  const [added, setAdded] = useState<Pick<Op, 'id' | 'prenom' | 'nom'> | null>(null)   // the newcomer, for the two follow-up steps
  // The same form can open the login and the payroll record, so a new person is entered once.
  const [also, setAlso] = useState({ login: false, pin: '', record: false, salary: '', hired: isoToday() })
  const [result, setResult] = useState<{ done: string[]; failed: string[] } | null>(null)
  const role = (getSession()?.role ?? '').toUpperCase()
  const mayAdd = ['ADMIN', 'MANAGER'].includes(role)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const detail = useQuery({ queryKey: ['operateurs', cur?.id], queryFn: () => api<Op>(`/api/operateurs/${cur!.id}`), enabled: open && !!cur })
  const refresh = () => qc.invalidateQueries({ queryKey: ['operateurs'] })
  const num = (v: number) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 3 }).format(v)

  const specialties = useMemo(() => optionsFrom((data ?? []).map((o) => o.specialite), f.specialite ? [f.specialite] : []), [data, f.specialite])
  const roleOptions = ROLES.map((v) => ({ value: v, label: t(`opr.role.${v}`) }))
  const statusOptions = STATUSES.map((v) => ({ value: v, label: t(`status.operateur.${v}`) }))
  const rateOptions = RATES.map((v) => ({ value: v, label: t(`opr.rate.${v}`) }))

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { prenom: f.prenom.trim(), nom: f.nom.trim(), specialite: f.specialite, role: f.role, type_taux: f.type, taux_horaire: f.type === 'PIECE' ? 0 : parseNumber(f.hourly) ?? 0, taux_piece: f.type === 'HORAIRE' ? 0 : parseNumber(f.piece) ?? 0, statut: f.statut }
      if (cur || f.tel.trim()) body.telephone = f.tel.trim()       // sent empty on an edit: removed
      if (cur || f.email.trim()) body.email = f.email.trim()
      return api<Saved>(cur ? `/api/operateurs/${cur.id}` : '/api/operateurs', { method: cur ? 'PUT' : 'POST', body })
    },
    onSuccess: refresh,
  })
  const openNew = () => { setCur(null); setF(empty()); setErr(''); setReqErr(''); setAlso({ login: false, pin: '', record: false, salary: '', hired: isoToday() }); setOpen(true) }
  // The banner stays until closed (it may hold a PIN shown only once): what follows is added to it.
  const report = (done: string[], failed: string[] = []) => { if (done.length || failed.length) setResult((r) => ({ done: [...(r?.done ?? []), ...done], failed: [...(r?.failed ?? []), ...failed] })) }
  const reportLogin = (o: Op, r?: Saved) => {
    const who = `${o.prenom} ${o.nom} — `
    report([
      ...(r?.comptes_fermes ?? []).map((username) => who + t('opr.loginClosed', { username })),
      ...(r?.comptes_ouverts ?? []).map((username) => who + t('opr.loginKept', { username })),
      ...(r?.compte_ferme ? [who + t('opr.loginStillClosed', { username: r.compte_ferme })] : []),
    ])
  }
  // From the list, never from what was typed: the server may have completed the record (default rate).
  async function openAdded(id: number) {
    const o = data?.find((x) => x.id === id) ?? (await refetch()).data?.find((x) => x.id === id)
    if (o) { openRow(o); setAdded(null) }
  }
  const openRow = (o: Op) => { setCur(o); setF(fromOp(o)); setErr(''); setReqErr(''); setOpen(true) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const missing = !f.prenom.trim() ? 'o-prenom' : !f.nom.trim() ? 'o-nom' : !f.specialite ? 'o-spec' : null
    if (missing) { setReqErr(t('opr.namesRequired')); return document.getElementById(missing)?.focus() }
    if (!cur && also.login && role === 'ADMIN' && !/^\d{4}$/.test(also.pin)) { setReqErr(t('opr.accountPinNeeded')); return document.getElementById('o-new-pin')?.focus() }
    if (!cur && also.record && !((parseNumber(also.salary) ?? -1) >= 0)) { setReqErr(t('pay.emp.baseInvalid')); return document.getElementById('o-new-salary')?.focus() }
    setReqErr('')
    const leaves = cur && LEFT.includes(f.statut) && f.statut !== status(cur) ? loginNote(cur) : ''
    if (leaves && !(await ask({ title: t(`status.operateur.${f.statut}`), message: leaves, confirmLabel: t('common.save') }))) return
    try {
      const r = await save.mutateAsync()
      setOpen(false)
      if (cur) reportLogin(cur, r)
      if (!cur && r?.id && (also.login || also.record)) return void (await addTheRest(r.id))
      setAdded(!cur && r?.id ? { id: r.id, prenom: f.prenom.trim(), nom: f.nom.trim() } : null)
    } catch (x) { setErr((x as Error).message) }
  }
  // The operator exists by now: each further step reports on its own, so one refusal loses nothing.
  async function addTheRest(id: number) {
    const done = [t('opr.addedDone', { name: `${f.prenom.trim()} ${f.nom.trim()}` })], failed: string[] = []
    if (also.login) {
      try {
        const u = await api<{ username: string; pin?: string }>(`/api/operateurs/${id}/create-user`, { method: 'POST', body: role === 'ADMIN' ? { pin: also.pin, role: 'OPERATOR' } : { role: 'OPERATOR' } })
        done.push(role === 'ADMIN' || !u.pin ? t('opr.accountCreated', { username: u.username }) : t('opr.accountCreatedPin', { username: u.username, pin: u.pin }))
      } catch (x) { failed.push(`${t('opr.account')} : ${(x as Error).message}`) }
    }
    if (also.record) {
      try {
        await api('/api/paie/employes', { method: 'POST', body: { nom: f.nom.trim(), prenom: f.prenom.trim(), poste: f.specialite, operateur_id: id, salaire_base: parseNumber(also.salary), ...(also.hired ? { date_embauche: also.hired } : {}) } })
        done.push(t('opr.recordCreated'))
      } catch (x) { failed.push(`${t('opr.addEmployee')} : ${(x as Error).message}`) }
    }
    report(done, failed)
    void refresh()
  }
  const rateText = (o: Op) => {
    const h = `${num(Number(o.taux_horaire ?? 0))} ${t('opr.perHour')}`, p = `${num(Number(o.taux_piece ?? 0))} ${t('opr.perPiece')}`
    return o.type_taux === 'PIECE' ? p : o.type_taux === 'BOTH' ? `${h} + ${p}` : h
  }
  const columns: Col<Op>[] = [
    { id: 'nom', header: t('opr.lastName'), accessor: (o) => o.nom, cell: (o) => <span className="font-medium">{o.nom}</span> },
    { id: 'prenom', header: t('opr.firstName'), accessor: (o) => o.prenom },
    { id: 'spec', header: t('opr.specialty'), accessor: (o) => o.specialite },
    { id: 'role', header: t('opr.role'), accessor: (o) => o.role ?? 'OPERATEUR', cell: (o) => t(`opr.role.${o.role ?? 'OPERATEUR'}`, { defaultValue: o.role ?? '' }) },
    { id: 'tel', header: t('opr.phone'), accessor: (o) => o.telephone },
    { id: 'taux', header: t('opr.rate'), accessor: (o) => Number(o.taux_horaire ?? 0), numeric: true, cell: rateText },
    { id: 'statut', header: t('opr.status'), accessor: (o) => status(o), cell: (o) => <StatusBadge kind="operateur" value={status(o)} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.operators')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('opr.new')}</button>} />
      {added && ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase()) && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-accent bg-surface p-4">
          <p className="flex-1 font-medium">{t('opr.added', { name: `${added.prenom} ${added.nom}` })}</p>
          <button type="button" onClick={() => void openAdded(added.id)} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('opr.addLogin')}</button>
          <Link to={`/people/employees?operateur=${added.id}`} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('opr.addEmployee')}</Link>
          <button type="button" onClick={() => setAdded(null)} className="rounded-md px-3 py-2 text-muted hover:text-fg">{t('common.close')}</button>
        </div>
      )}
      {/* stays in the page until closed: a generated PIN is shown only here */}
      {result && (
        <div role="status" className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-accent bg-surface p-4">
          <div className="flex-1 space-y-1">
            {result.done.map((m, i) => <p key={i} className="font-medium">{m}</p>)}
            {result.failed.map((m, i) => <p key={i} className="text-danger">{m}</p>)}
          </div>
          <button type="button" onClick={() => setResult(null)} className="rounded-md px-3 py-2 text-muted hover:text-fg">{t('common.close')}</button>
        </div>
      )}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="operateurs" empty={{ text: t('empty.operators'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.operators')}</button> }} rows={data ?? []} columns={columns} getRowId={(o) => o.id} loading={isLoading} onRowClick={openRow} exportName="operateurs" initialFacets={{ statut: 'ACTIF' }}
          facets={[{ id: 'role', label: t('opr.filterRole'), accessor: (o) => o.role ?? 'OPERATEUR', format: (v) => t(`opr.role.${v}`, { defaultValue: String(v) }) }, { id: 'statut', label: t('opr.filterStatus'), accessor: (o) => status(o), format: (v) => t(`status.operateur.${v}`, { defaultValue: String(v) }) }]} />
      )}
      <Drawer open={open} onOpenChange={setOpen} title={cur ? `${cur.prenom} ${cur.nom}` : t('opr.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              <Field required label={t('opr.firstName')} htmlFor="o-prenom"><input id="o-prenom" aria-invalid={!!reqErr && !f.prenom.trim()} value={f.prenom} onChange={(e) => set('prenom', e.target.value)} className={inputCls} autoFocus /></Field>
              <Field required label={t('opr.lastName')} htmlFor="o-nom"><input id="o-nom" aria-invalid={!!reqErr && !f.nom.trim()} value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} /></Field>
              <Field required label={t('opr.specialty')} htmlFor="o-spec"><SmartSelect id="o-spec" options={specialties} value={f.specialite || null} onChange={(v) => set('specialite', v === null ? '' : String(v))} onCreate={(x) => set('specialite', x)} /></Field>
              <Field label={t('opr.role')} htmlFor="o-role"><SmartSelect id="o-role" options={roleOptions} value={f.role} onChange={(v) => set('role', v === null ? 'OPERATEUR' : String(v))} /></Field>
              <Field label={t('opr.phone')} htmlFor="o-tel"><input id="o-tel" value={f.tel} onChange={(e) => set('tel', e.target.value)} className={inputCls} /></Field>
              <Field label={t('opr.email')} htmlFor="o-email"><input id="o-email" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} className={inputCls} /></Field>
              <Field label={t('opr.rateType')} htmlFor="o-type"><SmartSelect id="o-type" options={rateOptions} value={f.type} onChange={(v) => set('type', v === null ? 'HORAIRE' : String(v))} /></Field>
              <Field label={t('opr.status')} htmlFor="o-statut"><SmartSelect id="o-statut" options={statusOptions} value={f.statut} onChange={(v) => set('statut', v === null ? 'ACTIF' : String(v))} /></Field>
              {f.type !== 'PIECE' && <Field label={t('opr.hourly')} htmlFor="o-h"><input id="o-h" inputMode="decimal" value={f.hourly} onChange={(e) => set('hourly', e.target.value)} className={`${inputCls} num`} /></Field>}
              {f.type !== 'HORAIRE' && <Field label={t('opr.piece')} htmlFor="o-p"><input id="o-p" inputMode="decimal" value={f.piece} onChange={(e) => set('piece', e.target.value)} className={`${inputCls} num`} /></Field>}
              {!cur && mayAdd && (
                <fieldset className="space-y-3 rounded-md border border-line p-3 sm:col-span-2">
                  <legend className="px-1 text-sm font-medium text-muted">{t('opr.alsoCreate')}</legend>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={also.login} onChange={(e) => setAlso((a) => ({ ...a, login: e.target.checked }))} />{t('opr.alsoLogin')}</label>
                  {also.login && (role === 'ADMIN'
                    ? <Field required label={t('opr.accountPin')} htmlFor="o-new-pin" className="max-w-48"><input id="o-new-pin" type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={also.pin} onChange={(e) => setAlso((a) => ({ ...a, pin: e.target.value.replace(/\D/g, '') }))} className={inputCls} /></Field>
                    : <p className="text-sm text-muted">{t('opr.alsoPinAuto')}</p>)}
                  <label className="flex items-center gap-2"><input type="checkbox" checked={also.record} onChange={(e) => setAlso((a) => ({ ...a, record: e.target.checked }))} />{t('opr.alsoRecord')}</label>
                  {also.record && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field required label={t('pay.emp.base')} htmlFor="o-new-salary"><input id="o-new-salary" inputMode="decimal" value={also.salary} onChange={(e) => setAlso((a) => ({ ...a, salary: e.target.value }))} className={`${inputCls} num`} /></Field>
                      <Field label={t('opr.hired')} htmlFor="o-new-hired"><DateInput id="o-new-hired" value={also.hired} onChange={(e) => setAlso((a) => ({ ...a, hired: e.target.value }))} className={inputCls} /></Field>
                    </div>
                  )}
                </fieldset>
              )}
              {reqErr && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{reqErr}</p>}
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            </form>
            {cur && (
              <section className="border-t border-line pt-5">
                <h3 className="mb-2 font-semibold">{t('opr.recent')}</h3>
                {(detail.data?.operations_recentes ?? []).length === 0 ? <p className="text-muted">{t('opr.recentNone')}</p> : (
                  <ul>{detail.data!.operations_recentes!.map((r, i) => <li key={i} className="flex justify-between gap-3 border-t border-line py-1.5"><span>{r.operation_nom}</span><span className="num font-medium">{r.of_numero}</span><span className="num text-muted">{fmtDate(r.debut)}</span></li>)}</ul>
                )}
              </section>
            )}
            {/* Accounts are created by an administrator or a manager (server: operateurs.py) */}
            {cur && mayAdd && <Account op={cur} onDone={refresh} />}
            {cur && mayAdd && !LEFT.includes(status(cur)) && <Deactivate op={cur} onDone={(r) => { void refresh(); setOpen(false); reportLogin(cur, r) }} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function Account({ op, onDone }: { op: Op; onDone: () => void }) {
  const { t } = useT()
  const [pin, setPin] = useState('')
  const [role, setRole] = useState('OPERATOR')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  // Only an admin chooses the PIN; for a manager the server generates it (a "PIN already used"
  // answer would otherwise reveal another user's PIN) and it is shown once here.
  const isAdmin = (getSession()?.role ?? '').toUpperCase() === 'ADMIN'
  const create = useMutation({ mutationFn: () => api<{ username: string; pin?: string }>(`/api/operateurs/${op.id}/create-user`, { method: 'POST', body: isAdmin ? { pin: pin.trim(), role } : { role } }), onSuccess: onDone })
  async function run() {
    setErr(''); setOk('')
    if (isAdmin && !pin.trim()) return setErr(t('opr.accountPinNeeded'))
    try {
      const r = await create.mutateAsync()
      setOk(isAdmin || !r.pin ? t('opr.accountCreated', { username: r.username }) : t('opr.accountCreatedPin', { username: r.username, pin: r.pin }))
      setPin('')
    } catch (x) { setErr((x as Error).message) }
  }
  return (
    <section className="border-t border-line pt-5">
      <h3 className="mb-2 font-semibold">{t('opr.account')}</h3>
      {op.user_id ? <p>{t('opr.accountHas', { role: t(`opr.urole.${op.user_role}`, { defaultValue: op.user_role ?? '' }) })}</p> : LEFT.includes(status(op)) ? <p className="text-muted">{op.compte_ferme ? t('opr.loginIsClosed', { username: op.compte_ferme }) : t('opr.loginNone')}</p> : (
        <div className="space-y-3">
          {op.compte_ferme && <p className="rounded-md bg-warning-bg px-3 py-2 text-warning">{t('opr.loginIsClosed', { username: op.compte_ferme })}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {isAdmin && <Field label={t('opr.accountPin')} htmlFor="o-pin"><input id="o-pin" type="password" inputMode="numeric" maxLength={4} pattern="[0-9]{4}" aria-describedby="o-pin-hint" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value)} className={inputCls} /><p id="o-pin-hint" className="mt-1 text-sm text-muted">{t('opr.accountPinHint')}</p></Field>}
            <Field label={t('opr.accountRole')} htmlFor="o-urole"><SmartSelect id="o-urole" options={USER_ROLES.map((v) => ({ value: v, label: t(`opr.urole.${v}`) }))} value={role} onChange={(v) => setRole(v === null ? 'OPERATOR' : String(v))} /></Field>
          </div>
          {/* stays in the page, not in the passing message: a generated PIN is shown only here */}
          {ok && <p role="status" className="rounded-md bg-success-bg px-3 py-2 text-success">{ok}</p>}
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          {/* once created, the message (with the PIN shown once) stays; the button goes */}
          {!ok && <button type="button" onClick={run} disabled={create.isPending} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('opr.accountCreate')}</button>}
        </div>
      )}
    </section>
  )
}

function Deactivate({ op, onDone }: { op: Op; onDone: (r?: Saved) => void }) {
  const { t } = useT()
  const note = useLoginNote()(op)
  const [step, setStep] = useState(false)
  const [err, setErr] = useState('')
  const del = useMutation({ mutationFn: () => api<Saved>(`/api/operateurs/${op.id}`, { method: 'DELETE' }) })
  async function run() { setErr(''); try { onDone(await del.mutateAsync()) } catch (x) { setErr((x as Error).message) } }
  return (
    <section className="border-t border-line pt-5">
      <button type="button" onClick={() => { setErr(''); setStep(true) }} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('opr.deactivate')}</button>
      <ConfirmDialog open={step} title={t('opr.deactivate')} message={note ? `${t('opr.deactivateConfirm')}\n${note}` : t('opr.deactivateConfirm')} confirmLabel={t('opr.deactivateOk')} confirmDisabled={del.isPending} onCancel={() => setStep(false)} onConfirm={() => void run()}>
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      </ConfirmDialog>
    </section>
  )
}
