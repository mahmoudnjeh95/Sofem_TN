import { useMemo, useState } from 'react'
import { parseDecimal } from '../../lib/decimal'
import { useT } from '../../i18n'
import { Field, inputCls } from '../../components/Field'
import { SmartSelect } from '../../components/smart-select'
import { optionsFrom } from '../../lib/options'
import type { Client } from '../../lib/queries'
import { emptyForm, formFromClient, useDeactivateClient, useSaveClient, type ClientForm as Form } from './clientApi'

const PAY_MODES = ['Espèces', 'Chèque', 'Virement', 'Traite', 'Carte bancaire']
const COUNTRIES = ['Tunisie', 'France', 'Algérie', 'Libye', 'Maroc', 'Italie', 'Allemagne']
const DELAYS = [0, 15, 30, 45, 60, 90]

export const CLIENT_FORM_ID = 'client-form'

type Props = { client: Client | null; all: Client[]; onDone: () => void; onError: (m: string) => void; error: string; onBusy: (b: boolean) => void }

export function ClientForm({ client, all, onDone, onError, error, onBusy }: Props) {
  const { t } = useT()
  const [f, setF] = useState<Form>(() => (client ? formFromClient(client) : emptyForm()))
  const [nameErr, setNameErr] = useState('')
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const save = useSaveClient()
  const deactivate = useDeactivateClient()
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }))
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const duplicate = f.nom.trim().length >= 2 ? all.find((c) => c.id !== client?.id && norm(c.nom ?? '') === norm(f.nom)) : undefined

  const cities = useMemo(() => optionsFrom(all.map((c) => c.ville), f.ville ? [f.ville] : []), [all, f.ville])
  const countries = useMemo(() => optionsFrom(all.map((c) => c.pays), [...COUNTRIES, ...(f.pays ? [f.pays] : [])]), [all, f.pays])
  const modes = useMemo(() => optionsFrom(all.map((c) => c.mode_reglement), [...PAY_MODES, ...(f.mode_reglement ? [f.mode_reglement] : [])]), [all, f.mode_reglement])
  const delays = useMemo(() => {
    const vals = [...new Set([...DELAYS, ...all.map((c) => c.delai_paiement_jours).filter((n): n is number => n != null), ...(f.delai_paiement_jours != null ? [f.delai_paiement_jours] : [])])].sort((a, b) => a - b)
    return vals.map((n) => ({ value: n, label: n === 0 ? t('common.cash') : t('common.days', { n }) }))
  }, [all, f.delai_paiement_jours, t])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    onError('')
    if (!f.nom.trim()) return setNameErr(t('customers.nameRequired'))
    setNameErr('')
    const limit = parseDecimal(f.plafond_credit)
    if (limit !== undefined && !(limit >= 0)) return onError(t('customers.creditLimitInvalid'))
    if (!mfOk(f.matricule_fiscal, f.pays)) return onError(t('customers.taxIdInvalid'))
    onBusy(true)
    try {
      await save.mutateAsync({ id: client?.id, form: f })
      onDone()
    } catch (err) {
      onError((err as Error).message)
    } finally {
      onBusy(false)
    }
  }

  async function confirmDeactivate() {
    onError('')
    try {
      await deactivate.mutateAsync({ id: client!.id, reason })
      onDone()
    } catch (err) {
      onError((err as Error).message)
    }
  }

  return (
    <>
      <form id={CLIENT_FORM_ID} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field label={t('customers.name')} htmlFor="c-nom" className="sm:col-span-2">
          <input id="c-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} aria-invalid={!!nameErr} autoFocus />
          {nameErr && <p className="mt-1 text-sm text-danger">{nameErr}</p>}
          {!nameErr && duplicate && <p role="status" className="mt-1 text-sm text-warning">{t('customers.duplicateWarn', { nom: duplicate.nom, code: duplicate.code ?? '' })}</p>}
        </Field>
        <Field label={t('customers.contact')} htmlFor="c-contact"><input id="c-contact" value={f.contact} onChange={(e) => set('contact', e.target.value)} className={inputCls} /></Field>
        <Field label={t('customers.taxId')} htmlFor="c-mf">
          <input id="c-mf" value={f.matricule_fiscal} placeholder="1234567A/A/M/000" aria-invalid={!mfOk(f.matricule_fiscal, f.pays)} onChange={(e) => set('matricule_fiscal', e.target.value)} className={`${inputCls} num`} />
          {!mfOk(f.matricule_fiscal, f.pays) && <p className="mt-1 text-sm text-danger">{t('customers.taxIdInvalid')}</p>}
        </Field>
        <Field label={t('customers.address')} htmlFor="c-adresse" className="sm:col-span-2"><input id="c-adresse" value={f.adresse} onChange={(e) => set('adresse', e.target.value)} className={inputCls} /></Field>
        <Field label={t('customers.city')} htmlFor="c-ville"><SmartSelect id="c-ville" options={cities} value={f.ville || null} onChange={(v) => set('ville', v === null ? '' : String(v))} onCreate={(q) => set('ville', q)} clearable /></Field>
        <Field label={t('customers.country')} htmlFor="c-pays"><SmartSelect id="c-pays" options={countries} value={f.pays || null} onChange={(v) => set('pays', v === null ? '' : String(v))} onCreate={(q) => set('pays', q)} /></Field>
        <Field label={t('customers.phone')} htmlFor="c-tel"><input id="c-tel" value={f.telephone} onChange={(e) => set('telephone', e.target.value)} className={`${inputCls} num`} inputMode="tel" /></Field>
        <Field label={t('customers.email')} htmlFor="c-email"><input id="c-email" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} className={inputCls} /></Field>
        <Field label={t('customers.payMode')} htmlFor="c-mode"><SmartSelect id="c-mode" options={modes} value={f.mode_reglement || null} onChange={(v) => set('mode_reglement', v === null ? '' : String(v))} onCreate={(q) => set('mode_reglement', q)} clearable /></Field>
        <Field label={t('customers.payDelay')} htmlFor="c-delai"><SmartSelect id="c-delai" options={delays} value={f.delai_paiement_jours} onChange={(v) => set('delai_paiement_jours', v === null ? null : Number(v))} clearable /></Field>
        <Field label={t('customers.creditLimit')} htmlFor="c-plafond"><input id="c-plafond" inputMode="decimal" value={f.plafond_credit} onChange={(e) => set('plafond_credit', e.target.value)} className={`${inputCls} num`} /></Field>
        <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={f.soumis_retenue} onChange={(e) => set('soumis_retenue', e.target.checked)} />{t('customers.withholding')}</label>
        <Field label={t('customers.notes')} htmlFor="c-notes" className="sm:col-span-2"><textarea id="c-notes" rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} className={inputCls} /></Field>
      </form>

      {error && <p role="alert" className="mt-4 rounded-md bg-danger-bg px-3 py-2 text-danger">{error}</p>}

      {client && (
        <section className="mt-8 border-t border-line pt-4">
          {!asking ? (
            <button type="button" onClick={() => setAsking(true)} className="rounded-md border border-line px-3 py-2 text-danger hover:bg-danger-bg">{t('customers.deactivate')}</button>
          ) : (
            <div className="space-y-3">
              <p>{t('customers.deactivateAsk')}</p>
              <Field label={t('customers.reason')} htmlFor="c-reason"><input id="c-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
              <div className="flex gap-2">
                <button type="button" onClick={confirmDeactivate} className="rounded-md bg-danger px-3 py-2 font-semibold text-bg">{t('customers.confirmDeactivate')}</button>
                <button type="button" onClick={() => setAsking(false)} className="rounded-md border border-line px-3 py-2">{t('common.cancel')}</button>
              </div>
            </div>
          )}
        </section>
      )}
    </>
  )
}

/** Same rule as the server: a Tunisian customer's tax id looks like 1234567A/A/M/000 (empty is allowed). */
export function mfOk(mf: string, pays: string): boolean {
  const v = mf.replace(/\s+/g, '').toUpperCase()
  if (!v) return true
  if (!['tunisie', 'tunisia', 'tn', ''].includes(pays.trim().toLowerCase())) return true
  return /^\d{6,9}[A-Z](?:\/[A-Z]\/[A-Z]\/\d{3})?$/.test(v)
}
