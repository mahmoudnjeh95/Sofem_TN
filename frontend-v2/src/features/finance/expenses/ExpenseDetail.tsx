import { useState, type ReactNode } from 'react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { openDocument } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { money, fmtDate } from '../../../lib/format'
import { type Charge, MODES, type Mode, useComptes, useExpenseAction } from './api'
import { DateInput } from '../../../components/DateInput'

type Step = null | 'refuse' | 'pay' | 'cancel'
type Props = { charge: Charge; canEnter: boolean; canPay: boolean; canChief: boolean }

const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const danger = 'rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  )
}

/** One expense: facts, attachment and the workflow actions the router allows for the current status and role. */
export function ExpenseDetail({ charge: c, canEnter, canPay, canChief }: Props) {
  const { t } = useT()
  const act = useExpenseAction()
  const [step, setStep] = useState<Step>(null)
  const [reason, setReason] = useState('')
  const [reasonErr, setReasonErr] = useState('')
  const [docErr, setDocErr] = useState('')
  const done = { onSuccess: () => { setStep(null); setReason(''); setReasonErr('') } }
  const run = (path: string, body?: Record<string, unknown>) => act.mutate({ path, body }, done)

  const withReason = (fn: (motif: string) => void) => {
    if (reason.trim().length < 3) return setReasonErr(t('exp.act.reasonRequired'))
    setReasonErr('')
    fn(reason.trim())
  }
  const pending = c.statut === 'A_APPROUVER' && canChief
  const docs = c.a_justificatif

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="num text-lg font-semibold">{c.numero}</span>
        <StatusBadge kind="exp" value={c.statut} />
      </div>
      <div>
        <p className="font-medium">{c.libelle}</p>
        <p className="text-sm text-muted">{c.categorie_nom}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <Item label={t('exp.detail.date')}><span className="num">{fmtDate(c.date_charge)}</span></Item>
        <Item label={t('exp.detail.supplier')}>{c.fournisseur_nom || '—'}</Item>
        <Item label={t('exp.detail.piece')}>{c.numero_piece || '—'}</Item>
        <Item label={t('exp.detail.allocation')}>
          {c.of_numero || c.machine_nom ? (
            <>
              {c.of_numero && <div>{t('exp.detail.of', { numero: c.of_numero })}</div>}
              {c.machine_nom && <div>{t('exp.detail.machine', { nom: c.machine_nom })}</div>}
            </>
          ) : t('exp.detail.noAllocation')}
        </Item>
        {(c.statut === 'A_APPROUVER' || c.statut === 'APPROUVEE') && c.date_echeance && (
          <Item label={t('exp.detail.due')}><span className="num">{fmtDate(c.date_echeance)}</span></Item>
        )}
        {c.statut === 'PAYEE' && c.date_paiement && (
          <Item label={t('exp.pay.title')}>
            <div>{t('exp.detail.paidOn', { date: fmtDate(c.date_paiement) })}</div>
            <div className="text-muted">{[c.mode_paiement && t(`exp.mode.${c.mode_paiement}`), c.compte_nom, c.reference_paiement].filter(Boolean).join(' · ')}</div>
          </Item>
        )}
      </dl>
      <div className="rounded-md border border-line p-4 text-sm">
        <div className="flex justify-between py-0.5"><span>{t('exp.detail.ht')}</span><span className="num">{money(c.montant_ht)}</span></div>
        <div className="flex justify-between py-0.5"><span>{t('exp.detail.vat', { rate: c.taux_tva })}</span><span className="num">{money(c.montant_tva)}</span></div>
        {c.timbre > 0 && <div className="flex justify-between py-0.5"><span>{t('exp.detail.stamp')}</span><span className="num">{money(c.timbre)}</span></div>}
        <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><span>{t('exp.detail.ttc')}</span><span className="num">{money(c.montant_ttc)}</span></div>
        {Number(c.retenue_montant) > 0 && (<>
          <div className="flex justify-between py-0.5 text-muted"><span>{t('exp.detail.withholding', { rate: c.retenue_taux, nature: t(`exp.ret.${c.retenue_nature}`) })}</span><span className="num">− {money(Number(c.retenue_montant))}</span></div>
          <div className="flex justify-between py-0.5 font-medium"><span>{t('exp.detail.netPaid')}</span><span className="num">{money(Number(c.net_a_payer))}</span></div>
        </>)}
      </div>
      {c.statut === 'PAYEE' && Number(c.retenue_montant) > 0 && (
        <div>
          <button type="button" className={btn} onClick={() => openDocument(`/api/charges/${c.id}/certificat-retenue`).catch((x: Error) => setDocErr(x.message))}>{t('exp.act.certificate', { numero: c.retenue_certificat ?? '' })}</button>
        </div>
      )}
      {(c.statut === 'REJETEE' || c.statut === 'ANNULEE') && c.motif_rejet && (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-sm"><span className="font-medium">{t('exp.detail.reason')} :</span> {c.motif_rejet}</p>
      )}
      {docs && (
        <div>
          <button type="button" className={btn} onClick={() => openDocument(`/api/charges/${c.id}/justificatif`).catch((x: Error) => setDocErr(x.message))}>{t('exp.act.attachment')}</button>
          {docErr && <p role="alert" className="mt-2 text-sm text-danger">{docErr}</p>}
        </div>
      )}

      <section className="space-y-4 border-t border-line pt-5">
        <div className="flex flex-wrap gap-2">
          {c.statut === 'BROUILLON' && canEnter && <button type="button" className={primary} disabled={act.isPending} onClick={() => run(`/api/charges/${c.id}/soumettre`)}>{t('exp.act.submit')}</button>}
          {pending && <button type="button" className={primary} disabled={act.isPending} onClick={() => run(`/api/charges/${c.id}/decision`, { approuver: true })}>{t('exp.act.approve')}</button>}
          {pending && <button type="button" className={danger} onClick={() => setStep('refuse')}>{t('exp.act.refuse')}</button>}
          {c.statut === 'APPROUVEE' && canPay && <button type="button" className={primary} onClick={() => setStep('pay')}>{t('exp.act.pay')}</button>}
          {c.statut !== 'ANNULEE' && canChief && <button type="button" className={danger} onClick={() => setStep('cancel')}>{t('exp.act.cancel')}</button>}
        </div>

        {step === 'refuse' && (
          <div className="space-y-3">
            <Field label={t('exp.act.reason')} htmlFor="exp-reason">
              <input id="exp-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
              {reasonErr && <p className="mt-1 text-sm text-danger">{reasonErr}</p>}
            </Field>
            <button type="button" className={danger} disabled={act.isPending} onClick={() => withReason((motif) => run(`/api/charges/${c.id}/decision`, { approuver: false, motif }))}>{t('exp.act.refuseConfirm')}</button>
          </div>
        )}

        {step === 'cancel' && (
          <div className="space-y-3">
            <p className="text-sm text-muted">{t('exp.act.cancelWarn')}</p>
            <Field label={t('exp.act.reason')} htmlFor="exp-reason">
              <input id="exp-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
              {reasonErr && <p className="mt-1 text-sm text-danger">{reasonErr}</p>}
            </Field>
            <button type="button" className={danger} disabled={act.isPending} onClick={() => withReason((motif) => run(`/api/charges/${c.id}/annuler`, { motif }))}>{t('exp.act.cancelConfirm')}</button>
          </div>
        )}

        {step === 'pay' && <PayForm disabled={act.isPending} onSubmit={(body) => run(`/api/charges/${c.id}/payer`, body)} />}

        {act.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{act.error.message}</p>}
      </section>
    </div>
  )
}

const RS_NATURES = ['HONORAIRES', 'LOYERS', 'ACHATS', 'NON_RESIDENT'] as const

/** Payment form: mode, account (CAISSE for cash, BANQUE otherwise), date and reference, as POST /payer expects. */
function PayForm({ onSubmit, disabled }: { disabled: boolean; onSubmit: (body: Record<string, unknown>) => void }) {
  const { t } = useT()
  const comptes = useComptes(true)
  const [mode, setMode] = useState<Mode>('VIREMENT')
  const [compte, setCompte] = useState<number | null>(null)
  const [date, setDate] = useState(isoToday())
  const [ref, setRef] = useState('')
  const [rsNature, setRsNature] = useState<string | null>(null)
  const [rsRate, setRsRate] = useState('')
  const opts = (comptes.data ?? []).filter((x) => x.actif && (x.type === 'CAISSE') === (mode === 'ESPECES')).map((x) => ({ value: x.id, label: x.nom }))
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('exp.pay.mode')} htmlFor="exp-pay-mode">
          <SmartSelect id="exp-pay-mode" options={MODES.map((m) => ({ value: m, label: t(`exp.mode.${m}`) }))} value={mode} onChange={(v) => { setMode((v as Mode) ?? 'VIREMENT'); setCompte(null) }} />
        </Field>
        <Field label={t('exp.pay.account')} htmlFor="exp-pay-compte">
          <SmartSelect id="exp-pay-compte" options={opts} value={compte} clearable placeholder={t('exp.pay.defaultAccount')} onChange={(v) => setCompte(v === null ? null : Number(v))} />
        </Field>
        <Field label={t('exp.pay.date')} htmlFor="exp-pay-date">
          <DateInput id="exp-pay-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        </Field>
        <Field label={t('exp.pay.reference')} htmlFor="exp-pay-ref">
          <input id="exp-pay-ref" value={ref} onChange={(e) => setRef(e.target.value)} className={inputCls} />
        </Field>
        <Field label={t('exp.pay.withholding')} htmlFor="exp-pay-rs">
          <SmartSelect id="exp-pay-rs" options={RS_NATURES.map((n) => ({ value: n, label: t(`exp.ret.${n}`) }))} value={rsNature} clearable placeholder={t('exp.pay.withholdingNone')} onChange={(v) => setRsNature(v === null ? null : String(v))} />
        </Field>
        {rsNature && (
          <Field label={t('exp.pay.withholdingRate')} htmlFor="exp-pay-rs-rate">
            <input id="exp-pay-rs-rate" inputMode="decimal" value={rsRate} onChange={(e) => setRsRate(e.target.value)} placeholder={t('exp.pay.withholdingRateHint')} className={`${inputCls} num`} />
          </Field>
        )}
      </div>
      <button type="button" disabled={disabled} className={primary} onClick={() => {
        const body: Record<string, unknown> = { mode }
        if (compte !== null) body.compte_id = compte
        if (date) body.date_paiement = date
        if (ref.trim()) body.reference = ref.trim()
        if (rsNature) {
          body.retenue_nature = rsNature
          const r = Number(rsRate.replace(',', '.'))
          if (rsRate.trim() && Number.isFinite(r)) body.retenue_taux = r
        }
        onSubmit(body)
      }}>{t('exp.pay.submit')}</button>
    </div>
  )
}
