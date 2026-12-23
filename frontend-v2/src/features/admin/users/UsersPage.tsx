import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Flash } from '../../../components/Flash'
import { useState, type FormEvent } from 'react'
import { Plus, Wand2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { useAuth } from '../../../auth/authContext'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api, ApiError, keepSession } from '../../../lib/api'
import { useOptimisticMutation } from '../../../lib/queries'
import { fmtDate } from '../../../lib/format'
import { generatePassword, passwordOk } from '../../../lib/password'
import { PasswordInput, PasswordRules } from '../../../auth/PasswordFields'

type User = { id: number; nom: string; prenom: string; role: string; actif: boolean; username?: string | null; operateur_id?: number | null; mfa_enabled?: boolean; mfa_required?: boolean; last_login?: string | null; has_password?: boolean; must_change_password?: boolean }
type Roles = Record<string, { label?: string | null; level?: number }>
type Operateur = { id: number; nom: string; prenom: string }
type F = { prenom: string; nom: string; role: string; username: string; email: string; operateur: string; pin: string; password: string; mustChange: boolean }
type Errs = Partial<Record<'prenom' | 'nom' | 'pin' | 'operateur' | 'password', string>>

const FORM = 'usr-form'
const PIN_RE = /^\d{4}$/
const EMPTY: F = { prenom: '', nom: '', role: 'OPERATOR', username: '', email: '', operateur: '', pin: '', password: '', mustChange: true }
const fromUser = (u: User): F => ({ ...EMPTY, prenom: u.prenom ?? '', nom: u.nom ?? '', role: u.role, username: u.username ?? '', operateur: u.operateur_id ? String(u.operateur_id) : '' })
/** Username the server will generate when the field is left empty (first letter of the first name + last name). */
const guessUsername = (f: F) => f.username.trim() || (f.prenom.trim() && f.nom.trim() ? `${f.prenom.trim()[0].toLowerCase()}.${f.nom.trim().toLowerCase()}`.replace(/\s/g, '') : '')
const pwState = (u: User) => (!u.has_password ? 'none' : u.must_change_password ? 'temp' : 'set')
const statusOf = (u: User) => (u.actif ? 'ACTIF' : 'INACTIF')
const fmtStamp = (s?: string | null) => (s ? fmtDate(s, true) : null)
const errOf = (x: unknown) => (x as Error).message
const alertCls = 'rounded-md bg-danger-bg px-3 py-2 text-danger'
const btnDanger = 'rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg'

type Access = { name: string; username: string; password: string; temp: boolean }
/** Username and password to give to the person: they are not shown anywhere afterwards. */
function AccessDialog({ a, onClose }: { a: Access; onClose: () => void }) {
  const { t } = useT()
  const [state, setState] = useState<'' | 'ok' | 'fail'>('')
  const text = [t('usr.access.site', { url: window.location.origin }), `${t('usr.f.username')} : ${a.username}`, `${t('usr.f.password')} : ${a.password}`].join('\n')
  const copy = async () => { try { await navigator.clipboard.writeText(text); setState('ok') } catch { setState('fail') } }
  return (
    <ConfirmDialog open tone="primary" title={t('usr.access.title', { name: a.name })} message={t(a.temp ? 'usr.access.temp' : 'usr.access.keep')} cancelLabel={t('common.close')} confirmLabel={t('usr.access.copy')} onCancel={onClose} onConfirm={() => void copy()}>
      <pre dir="ltr" className="select-all overflow-x-auto rounded-md bg-surface-3 p-3 text-sm whitespace-pre-wrap">{text}</pre>
      {state && <p role="status" className="mt-2 text-sm">{t(state === 'ok' ? 'usr.access.copied' : 'usr.access.copyFail')}</p>}
    </ConfirmDialog>
  )
}

export function UsersPage() {
  const { t, i18n } = useT()
  const { session } = useAuth()
  const qc = useQueryClient()
  const isAdmin = session?.role === 'ADMIN'
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/api/auth/users'), enabled: isAdmin })
  const roles = useQuery({ queryKey: ['auth', 'roles'], queryFn: () => api<Roles>('/api/auth/roles'), enabled: isAdmin })
  const ops = useQuery({ queryKey: ['operateurs'], queryFn: () => api<Operateur[]>('/api/operateurs'), enabled: isAdmin })
  const weak = useQuery({ queryKey: ['users', 'weak-pins'], queryFn: () => api<{ users: { id: number; nom?: string; prenom?: string; username: string }[] }>('/api/auth/weak-pins'), enabled: isAdmin })

  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<User | null>(null)
  const [f, setF] = useState<F>(EMPTY)
  const [errs, setErrs] = useState<Errs>({})
  const [saveErr, setSaveErr] = useState('')
  const [notice, setNotice] = useState('')
  const [access, setAccess] = useState<Access | null>(null)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] })

  const roleLabel = (k: string) => (i18n.exists(`usr.role.${k}`) ? t(`usr.role.${k}`) : (roles.data?.[k]?.label ?? k))
  const roleOptions = Object.entries(roles.data ?? {}).sort((a, b) => (b[1].level ?? 0) - (a[1].level ?? 0)).map(([k]) => ({ value: k, label: roleLabel(k) }))
  if (f.role && !roleOptions.some((o) => o.value === f.role)) roleOptions.push({ value: f.role, label: roleLabel(f.role) })
  const opName = (id?: number | null) => {
    const o = (ops.data ?? []).find((x) => x.id === id)
    return o ? `${o.prenom} ${o.nom}` : null
  }
  const opOptions = (ops.data ?? []).map((o) => ({ value: String(o.id), label: `${o.prenom} ${o.nom}` }))

  const save = useMutation({
    mutationFn: ({ id, body }: { id: number | null; body: Record<string, unknown> }): Promise<{ username?: string } | void> =>
      id === null ? api<{ username?: string; token?: string }>('/api/auth/users', { method: 'POST', body }) : api<{ token?: string }>(`/api/auth/users/${id}`, { method: 'PUT', body }).then(keepSession),
    onSuccess: refresh,
  })

  const openNew = () => { setCur(null); setF(EMPTY); setErrs({}); setSaveErr(''); setNotice(''); setOpen(true) }
  const openRow = (u: User) => { setCur(u); setF(fromUser(u)); setErrs({}); setSaveErr(''); setNotice(''); setOpen(true) }
  const selected = cur ? (users.data ?? []).find((u) => u.id === cur.id) ?? cur : null

  async function submit(e: FormEvent) {
    e.preventDefault(); setSaveErr('')
    const v: Errs = {}
    if (!f.prenom.trim()) v.prenom = t('usr.err.required')
    if (!f.nom.trim()) v.nom = t('usr.err.required')
    if (!cur && !f.password) v.password = t('usr.err.required')
    else if (f.password && !passwordOk(f.password, guessUsername(f))) v.password = t('usr.err.password')
    if (f.pin && !PIN_RE.test(f.pin)) v.pin = t('usr.err.pin')
    // An operator account must be tied to its operator record, or the operator screen shows nothing.
    if (!cur && f.role === 'OPERATOR' && !f.operateur) v.operateur = t('usr.err.operatorRequired')
    setErrs(v)
    if (Object.keys(v).length) return
    const body: Record<string, unknown> = { prenom: f.prenom.trim(), nom: f.nom.trim(), role: f.role }
    if (f.password) { body.password = f.password; body.must_change_password = f.mustChange }
    if (f.pin) body.pin = f.pin
    if (!cur && f.username.trim()) body.username = f.username.trim()
    if (!cur && f.email.trim()) body.email = f.email.trim()
    if (f.operateur) body.operateur_id = Number(f.operateur)
    try {
      const r = await save.mutateAsync({ id: cur?.id ?? null, body })
      setOpen(false)
      // The only moment the password can be read: hand it over now.
      if (f.password) setAccess({ name: `${f.prenom} ${f.nom}`.trim(), username: (r ? r.username : undefined) ?? cur?.username ?? guessUsername(f), password: f.password, temp: f.mustChange })
    } catch (x) { setSaveErr(errOf(x)) }
  }

  const columns: Col<User>[] = [
    { id: 'nom', header: t('usr.col.nom'), accessor: (u) => u.nom, cell: (u) => <span className="font-medium">{u.nom}</span> },
    { id: 'username', header: t('usr.col.username'), accessor: (u) => u.username ?? '', cell: (u) => (u.username ? <span className="num">{u.username}</span> : '—') },
    { id: 'prenom', header: t('usr.col.prenom'), accessor: (u) => u.prenom },
    { id: 'role', header: t('usr.col.role'), accessor: (u) => roleLabel(u.role) },
    { id: 'operateur', header: t('usr.col.operator'), accessor: (u) => opName(u.operateur_id), cell: (u) => opName(u.operateur_id) ?? '—' },
    { id: 'password', header: t('usr.col.password'), accessor: (u) => t(`status.usrpw.${pwState(u)}`), cell: (u) => <StatusBadge kind="usrpw" value={pwState(u)} /> },
    { id: 'mfa', header: t('usr.col.mfa'), accessor: (u) => (u.mfa_enabled ? t('usr.mfaOn') : t('usr.mfaOff')) },
    { id: 'statut', header: t('usr.col.status'), accessor: (u) => statusOf(u), cell: (u) => <StatusBadge kind="usr" value={statusOf(u)} /> },
    { id: 'last', header: t('usr.col.lastLogin'), accessor: (u) => u.last_login ?? '', cell: (u) => fmtStamp(u.last_login) ?? t('usr.never') },
  ]

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title={t('nav.i.users')} />
        <QueryError error={new ApiError('', 403, null)} />
      </div>
    )
  }

  return (
    <div>
      <PageHeader title={t('nav.i.users')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('usr.new')}</button>} />
      {(weak.data?.users?.length ?? 0) > 0 && (
        <div role="alert" className="mb-4 rounded-md border border-danger bg-danger-bg px-4 py-3 text-danger">
          <p className="font-semibold">{t('usr.weakPins', { count: weak.data!.users.length })}</p>
          <p className="mt-1">{weak.data!.users.map((u) => `${u.prenom ?? ''} ${u.nom ?? ''}`.trim() || u.username).join(', ')}</p>
        </div>
      )}
      <Flash text={notice} />
      {access && <AccessDialog a={access} onClose={() => setAccess(null)} />}
      {users.error ? <QueryError error={users.error} onRetry={() => users.refetch()} /> : (
        <DataTable id="admin-users" empty={{ text: t('empty.users'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.users')}</button> }} rows={users.data ?? []} columns={columns} getRowId={(u) => u.id} loading={users.isLoading} onRowClick={openRow} exportName="utilisateurs"
          facets={[
            { id: 'role', label: t('usr.filter.role'), accessor: (u) => u.role, format: (v) => roleLabel(String(v)) },
            { id: 'statut', label: t('usr.filter.status'), accessor: (u) => statusOf(u), format: (v) => t(`status.usr.${v}`) },
          ]} />
      )}
      <Drawer open={open} onOpenChange={setOpen} title={selected ? `${selected.prenom} ${selected.nom}` : t('usr.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              <Field label={t('usr.f.prenom')} htmlFor="usr-prenom">
                <input id="usr-prenom" value={f.prenom} onChange={(e) => set('prenom', e.target.value)} className={inputCls} autoFocus />
                {errs.prenom && <p className="mt-1 text-sm text-danger">{errs.prenom}</p>}
              </Field>
              <Field label={t('usr.f.nom')} htmlFor="usr-nom">
                <input id="usr-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} />
                {errs.nom && <p className="mt-1 text-sm text-danger">{errs.nom}</p>}
              </Field>
              <Field label={t('usr.f.role')} htmlFor="usr-role" className="sm:col-span-2">
                <SmartSelect id="usr-role" options={roleOptions} value={f.role || null} onChange={(v) => set('role', v === null ? f.role : String(v))} />
              </Field>
              {cur && cur.username && (
                <Field label={t('usr.f.username')} htmlFor="usr-username-ro" className="sm:col-span-2">
                  <input id="usr-username-ro" value={cur.username} readOnly className={`${inputCls} num bg-surface-2`} />
                </Field>
              )}
              {!cur && (
                <>
                  <Field label={t('usr.f.username')} htmlFor="usr-username">
                    <input id="usr-username" value={f.username} onChange={(e) => set('username', e.target.value)} className={inputCls} />
                    <p className="mt-1 text-sm text-muted">{t('usr.f.usernameHint')}</p>
                  </Field>
                  <Field label={t('usr.f.email')} htmlFor="usr-email">
                    <input id="usr-email" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} className={inputCls} />
                  </Field>
                </>
              )}
              <Field label={t('usr.f.operator')} htmlFor="usr-op" className="sm:col-span-2">
                <SmartSelect id="usr-op" options={opOptions} value={f.operateur || null} clearable={!cur} placeholder={t('usr.f.operatorNone')} onChange={(v) => {
                  set('operateur', v === null ? '' : String(v))
                  // A new account for someone already on the shop floor: their name is known, do not type it again.
                  const who = cur ? undefined : (ops.data ?? []).find((o) => String(o.id) === String(v))
                  if (who) { if (!f.prenom.trim()) set('prenom', who.prenom); if (!f.nom.trim()) set('nom', who.nom) }
                }} />
                {cur && <p className="mt-1 text-sm text-muted">{t('usr.f.operatorLocked')}</p>}
                {errs.operateur && <p className="mt-1 text-sm text-danger">{errs.operateur}</p>}
              </Field>
              <div className="space-y-3 sm:col-span-2">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <PasswordInput id="usr-password" label={cur ? t('usr.f.passwordNew') : t('usr.f.password')} value={f.password} onChange={(v) => set('password', v)} autoComplete="new-password" describedBy="usr-password-rules" />
                  </div>
                  <button type="button" onClick={() => set('password', generatePassword())} title={t('usr.generateHint')}
                    className="inline-flex h-[38px] items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium hover:border-accent"><Wand2 size={15} aria-hidden />{t('usr.generate')}</button>
                </div>
                {cur && !f.password && <p className="text-sm text-muted">{t('usr.f.passwordNewHint')}</p>}
                {errs.password && <p className="text-sm text-danger">{errs.password}</p>}
                {f.password && <PasswordRules id="usr-password-rules" password={f.password} username={guessUsername(f)} />}
                {f.password && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={f.mustChange} onChange={(e) => set('mustChange', e.target.checked)} />
                    {t('usr.f.mustChange')}
                  </label>
                )}
              </div>
              <Field label={cur ? t('usr.f.pinNew') : t('usr.f.pin')} htmlFor="usr-pin" className="sm:col-span-2">
                <input id="usr-pin" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={f.pin} onChange={(e) => set('pin', e.target.value.replace(/\D/g, ''))} className={inputCls} />
                <p className="mt-1 text-sm text-muted">{cur ? t('usr.f.pinNewHint') : t('usr.f.pinHint')}</p>
                {errs.pin && <p className="mt-1 text-sm text-danger">{errs.pin}</p>}
              </Field>
              {saveErr && <p role="alert" className={`${alertCls} sm:col-span-2`}>{saveErr}</p>}
            </form>
            {selected && (
              <>
                <StatusSection user={selected} onDone={() => { refresh(); setOpen(false) }} />
                <MfaSection user={selected} />
                <DeleteSection user={selected} onDone={(msg) => { setNotice(msg ?? ''); refresh(); setOpen(false) }} />
              </>
            )}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function StatusSection({ user, onDone }: { user: User; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [err, setErr] = useState('')
  // Optimistic: the list shows the new state at once and rolls back if the server refuses.
  const toggle = useOptimisticMutation<void>({
    mutationFn: () => api(`/api/auth/users/${user.id}`, { method: 'PUT', body: { actif: !user.actif } }),
    targets: [{ queryKey: ['users'], apply: (cur) => (Array.isArray(cur) ? (cur as User[]).map((u) => (u.id === user.id ? { ...u, actif: !user.actif } : u)) : cur) }],
  })
  async function run() { setErr(''); try { await toggle.mutateAsync(); setStep(false); onDone() } catch (x) { setErr(errOf(x)) } }
  return (
    <section className="border-t border-line pt-5">
      <h3 className="mb-2 font-semibold">{t('usr.sec.status')}</h3>
      <button type="button" onClick={() => { setErr(''); setStep(true) }} className={btnDanger}>{user.actif ? t('usr.deactivate') : t('usr.activate')}</button>
      <ConfirmDialog open={step} title={user.actif ? t('usr.deactivate') : t('usr.activate')} message={user.actif ? t('usr.deactivateConfirm') : t('usr.activateConfirm')}
        confirmLabel={user.actif ? t('usr.toggleOkOff') : t('usr.toggleOkOn')} confirmDisabled={toggle.isPending} onCancel={() => setStep(false)} onConfirm={() => void run()}>
        {err && <p role="alert" className={alertCls}>{err}</p>}
      </ConfirmDialog>
    </section>
  )
}

function MfaSection({ user }: { user: User }) {
  const { t } = useT()
  const qc = useQueryClient()
  const [step, setStep] = useState(false)
  const [err, setErr] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] })
  const disable = useMutation({ mutationFn: () => api(`/api/auth/users/${user.id}/mfa/disable`, { method: 'POST' }), onSuccess: () => { setStep(false); refresh() } })
  async function run(fn: () => Promise<unknown>) { setErr(''); try { await fn() } catch (x) { setErr(errOf(x)) } }
  return (
    <section className="border-t border-line pt-5">
      <h3 className="mb-2 font-semibold">{t('usr.sec.mfa')}</h3>
      <p className="mb-3 text-muted">{user.mfa_enabled ? t('usr.mfaOn') : t('usr.mfaOff')}</p>
      {!user.mfa_enabled ? (
        <p className="text-sm text-muted">{user.mfa_required ? t('usr.mfaRequired') : t('usr.mfaSelf')}</p>
      ) : (
        <button type="button" onClick={() => { setErr(''); setStep(true) }} className={btnDanger}>{t('usr.mfaDisable')}</button>
      )}
      <ConfirmDialog open={step} title={t('usr.mfaDisable')} message={t('usr.mfaDisableConfirm')} confirmLabel={t('usr.mfaDisableOk')} confirmDisabled={disable.isPending} onCancel={() => { setStep(false); setErr('') }} onConfirm={() => void run(() => disable.mutateAsync())}>
        {err && <p role="alert" className={alertCls}>{err}</p>}
      </ConfirmDialog>
    </section>
  )
}

function DeleteSection({ user, onDone }: { user: User; onDone: (message?: string) => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [err, setErr] = useState('')
  const del = useMutation({ mutationFn: () => api<{ message?: string }>(`/api/auth/users/${user.id}`, { method: 'DELETE' }) })
  async function run() { setErr(''); try { const r = await del.mutateAsync(); onDone(r?.message) } catch (x) { setErr(errOf(x)) } }
  return (
    <section className="border-t border-line pt-5">
      <h3 className="mb-2 font-semibold">{t('usr.sec.delete')}</h3>
      <button type="button" onClick={() => { setErr(''); setStep(true) }} className={btnDanger}>{t('usr.delete')}</button>
      <ConfirmDialog open={step} title={t('usr.delete')} message={t('usr.deleteConfirm')} confirmLabel={t('usr.deleteOk')} confirmDisabled={del.isPending} onCancel={() => setStep(false)} onConfirm={() => void run()}>
        {err && <p role="alert" className={alertCls}>{err}</p>}
      </ConfirmDialog>
    </section>
  )
}
