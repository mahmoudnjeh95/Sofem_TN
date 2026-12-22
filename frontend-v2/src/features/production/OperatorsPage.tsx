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

type Op = { id: number; nom: string; prenom: string; specialite?: string | null; role?: string | null; telephone?: string | null; email?: string | null; taux_horaire?: number; taux_piece?: number; type_taux?: string | null; statut?: string | null; actif?: boolean; user_id?: number | null; user_role?: string | null; operations_recentes?: { operation_nom: string; statut?: string; of_numero?: string; debut?: string | null }[] }
type F = { prenom: string; nom: string; specialite: string; role: string; tel: string; email: string; type: string; hourly: string; piece: string; statut: string }
const ROLES = ['OPERATEUR', 'TECHNICIEN', 'CHEF_ATELIER', 'RESPONSABLE']
const STATUSES = ['ACTIF', 'CONGE', 'INACTIF', 'RETRAITE', 'SUSPENDU']
const RATES = ['HORAIRE', 'PIECE', 'BOTH']
const USER_ROLES = ['OPERATOR', 'SUPERVISOR', 'CHEF_ATELIER', 'MANAGER']
const FORM = 'opr-form'
const status = (o: Op) => o.statut ?? (o.actif === false ? 'INACTIF' : 'ACTIF')
const empty = (): F => ({ prenom: '', nom: '', specialite: '', role: 'OPERATEUR', tel: '', email: '', type: 'HORAIRE', hourly: '', piece: '', statut: 'ACTIF' })
const fromOp = (o: Op): F => ({ prenom: o.prenom, nom: o.nom, specialite: o.specialite ?? '', role: o.role ?? 'OPERATEUR', tel: o.telephone ?? '', email: o.email ?? '', type: o.type_taux ?? 'HORAIRE', hourly: o.taux_horaire ? String(o.taux_horaire) : '', piece: o.taux_piece ? String(o.taux_piece) : '', statut: status(o) })

export function OperatorsPage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['operateurs'], queryFn: () => api<Op[]>('/api/operateurs') })
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<Op | null>(null)
  const [f, setF] = useState<F>(empty())
  const [err, setErr] = useState('')
  const [reqErr, setReqErr] = useState('')
  const [added, setAdded] = useState<Op | null>(null)   // the newcomer, for the two follow-up steps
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
      if (f.tel.trim()) body.telephone = f.tel.trim()
      if (f.email.trim()) body.email = f.email.trim()
      return api<{ id?: number }>(cur ? `/api/operateurs/${cur.id}` : '/api/operateurs', { method: cur ? 'PUT' : 'POST', body })
    },
    onSuccess: refresh,
  })
  const openNew = () => { setCur(null); setF(empty()); setErr(''); setReqErr(''); setOpen(true) }
  const openRow = (o: Op) => { setCur(o); setF(fromOp(o)); setErr(''); setReqErr(''); setOpen(true) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const missing = !f.prenom.trim() ? 'o-prenom' : !f.nom.trim() ? 'o-nom' : !f.specialite ? 'o-spec' : null
    if (missing) { setReqErr(t('opr.namesRequired')); return document.getElementById(missing)?.focus() }
    setReqErr('')
    try {
      const r = await save.mutateAsync()
      setOpen(false)
      setAdded(!cur && r?.id ? { id: r.id, prenom: f.prenom.trim(), nom: f.nom.trim(), specialite: f.specialite, role: f.role, statut: f.statut } as Op : null)
    } catch (x) { setErr((x as Error).message) }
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
          <button type="button" onClick={() => { openRow(added); setAdded(null) }} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('opr.addLogin')}</button>
          <Link to={`/people/employees?operateur=${added.id}`} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('opr.addEmployee')}</Link>
          <button type="button" onClick={() => setAdded(null)} className="rounded-md px-3 py-2 text-muted hover:text-fg">{t('common.close')}</button>
        </div>
      )}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="operateurs" empty={{ text: t('empty.operators'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.operators')}</button> }} rows={data ?? []} columns={columns} getRowId={(o) => o.id} loading={isLoading} onRowClick={openRow} exportName="operateurs"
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
            {cur && ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase()) && <Account op={cur} onDone={refresh} />}
            {cur && <Deactivate op={cur} onDone={() => { refresh(); setOpen(false) }} />}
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
      {op.user_id ? <p>{t('opr.accountHas', { role: t(`opr.urole.${op.user_role}`, { defaultValue: op.user_role ?? '' }) })}</p> : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {isAdmin && <Field label={t('opr.accountPin')} htmlFor="o-pin"><input id="o-pin" type="password" inputMode="numeric" maxLength={4} pattern="[0-9]{4}" aria-describedby="o-pin-hint" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value)} className={inputCls} /><p id="o-pin-hint" className="mt-1 text-sm text-muted">{t('opr.accountPinHint')}</p></Field>}
            <Field label={t('opr.accountRole')} htmlFor="o-urole"><SmartSelect id="o-urole" options={USER_ROLES.map((v) => ({ value: v, label: t(`opr.urole.${v}`) }))} value={role} onChange={(v) => setRole(v === null ? 'OPERATOR' : String(v))} /></Field>
          </div>
          {ok && <p role="status" className="rounded-md bg-success-bg px-3 py-2 text-success">{ok}</p>}
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          {/* once created, the message (with the PIN shown once) stays; the button goes */}
          {!ok && <button type="button" onClick={run} disabled={create.isPending} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('opr.accountCreate')}</button>}
        </div>
      )}
    </section>
  )
}

function Deactivate({ op, onDone }: { op: Op; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [err, setErr] = useState('')
  const del = useMutation({ mutationFn: () => api(`/api/operateurs/${op.id}`, { method: 'DELETE' }) })
  async function run() { setErr(''); try { await del.mutateAsync(); onDone() } catch (x) { setErr((x as Error).message) } }
  return (
    <section className="border-t border-line pt-5">
      {!step ? <button type="button" onClick={() => setStep(true)} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('opr.deactivate')}</button> : (
        <div className="space-y-3">
          <p className="font-medium">{t('opr.deactivateConfirm')}</p>
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={() => { setStep(false); setErr('') }} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
            <button type="button" onClick={run} disabled={del.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('opr.deactivateOk')}</button>
          </div>
        </div>
      )}
    </section>
  )
}
