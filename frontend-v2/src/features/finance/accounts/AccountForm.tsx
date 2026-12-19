import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { ACCT, fmtDay, refreshAccounts, type Banque, type Compte, type ComptesResp } from './api'
import { useOptimisticMutation } from '../../../lib/queries'
import { DateInput } from '../../../components/DateInput'

type Form = {
  code: string; nom: string; type: 'CAISSE' | 'BANQUE'; banque: number | null; rib: string; solde: string; date: string
  par_defaut: boolean
}
const fromCompte = (c: Compte | null): Form =>
  c
    ? { code: c.code, nom: c.nom, type: c.type, banque: c.banque_id, rib: c.rib ?? '', solde: String(c.solde_initial), date: c.date_ouverture.slice(0, 10), par_defaut: c.par_defaut }
    : { code: '', nom: '', type: 'BANQUE', banque: null, rib: '', solde: '0', date: isoToday(), par_defaut: false }

/** Create or edit an account (CompteIn). Read-only for roles that cannot change accounts. */
export function AccountForm({ compte, banques, canEdit, onDone }: { compte: Compte | null; banques: Banque[]; canEdit: boolean; onDone: () => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const [f, setF] = useState<Form>(() => fromCompte(compte))
  const [err, setErr] = useState('')
  const [bank, setBank] = useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }))
  const bankOpts = banques.filter((b) => b.actif).map((b) => ({ value: b.id, label: b.code_rib ? `${b.code_rib} · ${b.nom}` : b.nom }))
  // the first two digits of a Tunisian RIB are the bank's code: pick the bank, or warn when they disagree
  const bankOf = (rib: string) => { const d = rib.replace(/\D/g, ''); return d.length >= 2 ? banques.find((b) => b.actif && b.code_rib === d.slice(0, 2)) ?? null : null }
  const ribBank = bankOf(f.rib)
  const onRib = (v: string) => setF((s) => { const b = bankOf(v); return { ...s, rib: v, banque: s.banque === null && b ? b.id : s.banque } })
  const typeOpts = (['BANQUE', 'CAISSE'] as const).map((v) => ({ value: v, label: t(`acct.type.${v}`) }))

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      compte ? api(`/api/tresorerie/comptes/${compte.id}`, { method: 'PUT', body }) : api('/api/tresorerie/comptes', { method: 'POST', body }),
    onSuccess: () => { refreshAccounts(qc); onDone() },
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    if (!f.code.trim() || !f.nom.trim()) return setErr(t('acct.form.required'))
    const body = {
      code: f.code.trim(), nom: f.nom.trim(), type: f.type,
      banque_id: f.type === 'BANQUE' ? f.banque : null,
      rib: f.type === 'BANQUE' ? f.rib.trim() || null : null,
      solde_initial: Number(f.solde) || 0, date_ouverture: f.date || null,
      par_defaut: f.par_defaut, actif: compte ? compte.actif : true,
    }
    try { await save.mutateAsync(body) } catch (x) { setErr((x as Error).message) }
  }

  if (!canEdit) {
    return (
      <div className="space-y-3">
        <p className="rounded-md bg-surface-2 px-3 py-2 text-muted">{t('acct.form.readOnly')}</p>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-sm text-muted">{t('acct.form.code')}</dt><dd className="font-medium">{compte?.code}</dd></div>
          <div><dt className="text-sm text-muted">{t('acct.form.type')}</dt><dd className="font-medium">{compte ? t(`acct.type.${compte.type}`) : ''}</dd></div>
          <div><dt className="text-sm text-muted">{t('acct.form.bank')}</dt><dd className="font-medium">{compte?.banque_nom ?? ''}</dd></div>
          <div><dt className="text-sm text-muted">{t('acct.form.rib')}</dt><dd className="font-medium">{compte?.rib ?? ''}</dd></div>
          <div><dt className="text-sm text-muted">{t('acct.form.openingDate')}</dt><dd className="font-medium">{fmtDay(compte?.date_ouverture)}</dd></div>
        </dl>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field label={t('acct.form.code')} htmlFor="acct-code"><input id="acct-code" value={f.code} onChange={(e) => set('code', e.target.value)} className={inputCls} /></Field>
        <Field label={t('acct.form.type')} htmlFor="acct-type">
          <SmartSelect id="acct-type" options={typeOpts} value={f.type} onChange={(v) => set('type', v === 'CAISSE' ? 'CAISSE' : 'BANQUE')} />
        </Field>
        <Field label={t('acct.form.name')} htmlFor="acct-nom" className="sm:col-span-2">
          <input id="acct-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} placeholder={t('acct.form.namePlaceholder')} className={inputCls} />
        </Field>
        {f.type === 'BANQUE' && (
          <>
            <Field label={t('acct.form.bank')} htmlFor="acct-banque">
              <SmartSelect id="acct-banque" options={bankOpts} value={f.banque} clearable onChange={(v) => set('banque', v === null ? null : Number(v))} />
              <button type="button" onClick={() => setBank((b) => !b)} className="mt-1 text-sm text-accent hover:underline">{t('acct.form.newBank')}</button>
            </Field>
            <Field label={t('acct.form.rib')} htmlFor="acct-rib"><input id="acct-rib" value={f.rib} onChange={(e) => onRib(e.target.value)} className={inputCls} />
              {ribBank && f.banque !== null && ribBank.id !== f.banque && <p role="status" className="mt-1 text-sm text-warning">{t('pay.bank.ribMismatch', { code: ribBank.code_rib ?? '', name: ribBank.nom })}</p>}</Field>
          </>
        )}
        <Field label={t('acct.form.opening')} htmlFor="acct-solde">
          <input id="acct-solde" inputMode="decimal" value={f.solde} onChange={(e) => set('solde', e.target.value)} className={`${inputCls} num`} />
        </Field>
        <Field label={t('acct.form.openingDate')} htmlFor="acct-date"><DateInput id="acct-date" value={f.date} onChange={(e) => set('date', e.target.value)} className={inputCls} /></Field>
        <label className="flex items-start gap-2 sm:col-span-2">
          <input type="checkbox" checked={f.par_defaut} onChange={(e) => set('par_defaut', e.target.checked)} className="mt-1" />
          <span>{t('acct.form.default')}</span>
        </label>
        <p className="text-sm text-muted sm:col-span-2">{t('acct.form.openingHint')}</p>
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
        <div className="sm:col-span-2">
          <button type="submit" disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">
            {save.isPending ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </form>
      {bank && f.type === 'BANQUE' && <NewBank onCreated={(id) => { set('banque', id); setBank(false) }} />}
      {compte && <ToggleActive compte={compte} onDone={onDone} />}
    </div>
  )
}

function NewBank({ onCreated }: { onCreated: (id: number) => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const [nom, setNom] = useState('')
  const [err, setErr] = useState('')
  const add = useMutation({
    mutationFn: () => api<{ id: number }>('/api/tresorerie/banques', { method: 'POST', body: { code: code.trim(), nom: nom.trim(), actif: true } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['acct', 'banques'] }); onCreated(r.id) },
  })
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    if (!code.trim() || !nom.trim()) return setErr(t('acct.form.bankRequired'))
    try { await add.mutateAsync() } catch (x) { setErr((x as Error).message) }
  }
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl border border-line bg-surface-2 p-4 sm:grid-cols-2" noValidate>
      <p className="font-medium sm:col-span-2">{t('acct.form.newBank')}</p>
      <Field label={t('acct.form.bankCode')} htmlFor="acct-bank-code"><input id="acct-bank-code" value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} /></Field>
      <Field label={t('acct.form.bankName')} htmlFor="acct-bank-nom"><input id="acct-bank-nom" value={nom} onChange={(e) => setNom(e.target.value)} className={inputCls} /></Field>
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
      <div className="sm:col-span-2">
        <button type="submit" disabled={add.isPending} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent disabled:opacity-60">{t('acct.form.bankAdd')}</button>
      </div>
    </form>
  )
}

/** Deactivate / reactivate: PUT the account with its current fields and the flag flipped, after an in-page confirmation. */
function ToggleActive({ compte, onDone }: { compte: Compte; onDone: () => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const [step, setStep] = useState(false)
  const [err, setErr] = useState('')
  const toggle = useOptimisticMutation<void>({
    mutationFn: () => api(`/api/tresorerie/comptes/${compte.id}`, {
      method: 'PUT',
      body: {
        code: compte.code, nom: compte.nom, type: compte.type, banque_id: compte.banque_id, rib: compte.rib,
        solde_initial: Number(compte.solde_initial), date_ouverture: compte.date_ouverture.slice(0, 10),
        par_defaut: compte.par_defaut, actif: !compte.actif,
      },
    }),
    targets: [{ queryKey: [ACCT, 'comptes'], apply: (cur: ComptesResp) => (cur?.comptes ? { ...cur, comptes: cur.comptes.map((c) => (c.id === compte.id ? { ...c, actif: !compte.actif } : c)) } : cur) }],
    onSuccess: () => { refreshAccounts(qc); onDone() },
  })
  async function run() {
    setErr('')
    try { await toggle.mutateAsync() } catch (x) { setErr((x as Error).message) }
  }
  return (
    <section className="border-t border-line pt-5">
      {!step ? (
        <button type="button" onClick={() => setStep(true)} className={`rounded-md border px-4 py-2 font-medium ${compte.actif ? 'border-danger text-danger hover:bg-danger-bg' : 'border-line hover:border-accent'}`}>
          {t(compte.actif ? 'acct.deactivate' : 'acct.reactivate')}
        </button>
      ) : (
        <div className="space-y-3">
          <p className="font-medium">{t(compte.actif ? 'acct.deactivateConfirm' : 'acct.reactivateConfirm')}</p>
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={run} disabled={toggle.isPending} className={`rounded-md px-4 py-2 font-semibold text-on-accent disabled:opacity-60 ${compte.actif ? 'bg-danger' : 'bg-accent'}`}>
              {t(compte.actif ? 'acct.deactivateOk' : 'acct.reactivateOk')}
            </button>
            <button type="button" onClick={() => setStep(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
          </div>
        </div>
      )}
    </section>
  )
}
