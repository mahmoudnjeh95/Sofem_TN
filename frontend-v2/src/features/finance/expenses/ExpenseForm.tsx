import { useMemo, useState } from 'react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { isoToday } from '../../../lib/dates'
import { money } from '../../../lib/format'
import { optionsFrom } from '../../../lib/options'
import { useOrdres } from '../../../lib/queries'
import { type Charge, MODES, type Mode, TVA_RATES, readBase64, ttcOf, useCategories, useComptes, useCreateExpense, useMachines } from './api'
import { DateInput } from '../../../components/DateInput'

type F = {
  categorie: number | null; date: string; fournisseur: string; piece: string; libelle: string; ht: string; tva: number; timbre: string
  of: number | null; machine: number | null; echeance: string; payMode: Mode | null; compte: number | null; reference: string; fichier: File | null
}
type Errs = Partial<Record<'categorie' | 'libelle' | 'ht' | 'fichier', string>>
const MAX_FILE = 5 * 1024 * 1024
/** The stored type is served back as-is, so only types that cannot carry script are accepted (no HTML, no SVG). */
const RECEIPT_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']
const empty = (): F => ({ categorie: null, date: isoToday(), fournisseur: '', piece: '', libelle: '', ht: '', tva: 19, timbre: '', of: null, machine: null, echeance: '', payMode: null, compte: null, reference: '', fichier: null })

type Props = { charges: Charge[]; seuil?: number; canPay: boolean; canMachine: boolean; onDone: () => void }

/** New expense. Sends only the fields the user filled, as POST /api/charges expects. */
export function ExpenseForm({ charges, seuil, canPay, canMachine, onDone }: Props) {
  const { t } = useT()
  const cats = useCategories()
  const comptes = useComptes(canPay)
  const ords = useOrdres()
  const machines = useMachines(canMachine)
  const create = useCreateExpense()
  const [f, setF] = useState<F>(empty)
  const [errs, setErrs] = useState<Errs>({})
  const [err, setErr] = useState('')
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))

  const [recalled, setRecalled] = useState('')
  /** A known supplier: category, label, VAT and stamp come from their last expense, without overwriting anything typed. */
  const pickSupplier = (name: string) => {
    const last = charges.filter((c) => name && c.fournisseur_nom === name && c.statut !== 'REJETEE').sort((a, b) => b.date_charge.localeCompare(a.date_charge) || b.id - a.id)[0]
    const fill = !!last && f.categorie === null && !f.libelle.trim()
    setRecalled(fill ? last.numero : '')
    setF((s) => ({ ...s, fournisseur: name, ...(fill ? { categorie: last.categorie_id, libelle: last.libelle, tva: Number(last.taux_tva), timbre: Number(last.timbre) ? String(Number(last.timbre)) : '' } : {}) }))
  }
  const categories = useMemo(() => (cats.data ?? []).filter((c) => c.actif || c.id === f.categorie).map((c) => ({ value: c.id, label: c.nom, hint: c.compte_comptable ?? undefined })), [cats.data, f.categorie])
  const suppliers = useMemo(() => optionsFrom(charges.map((c) => c.fournisseur_nom)), [charges])
  const ofs = useMemo(() => (ords.data ?? []).filter((o) => o.statut !== 'CANCELLED').map((o) => ({ value: o.id, label: o.numero, hint: o.produit_nom ?? undefined })), [ords.data])
  const machineOpts = useMemo(() => (machines.data ?? []).map((m) => ({ value: m.id, label: m.nom, hint: m.code })), [machines.data])
  const modeOpts = MODES.map((m) => ({ value: m, label: t(`exp.mode.${m}`) }))
  const compteOpts = useMemo(() => (comptes.data ?? []).filter((c) => c.actif && (c.type === 'CAISSE') === (f.payMode === 'ESPECES')).map((c) => ({ value: c.id, label: c.nom })), [comptes.data, f.payMode])
  const ht = Number(f.ht) || 0
  const ttc = ttcOf(ht, f.tva, Number(f.timbre) || 0)

  async function submit(soumettre: boolean) {
    setErr('')
    const e: Errs = {}
    if (f.categorie === null) e.categorie = t('exp.form.categoryRequired')
    if (f.libelle.trim().length < 3) e.libelle = t('exp.form.labelRequired')
    if (!(ht > 0)) e.ht = t('exp.form.htRequired')
    if (f.fichier && !RECEIPT_TYPES.includes(f.fichier.type)) e.fichier = t('exp.form.attachmentType')
    else if (f.fichier && f.fichier.size > MAX_FILE) e.fichier = t('exp.form.attachmentTooBig')
    setErrs(e)
    if (Object.keys(e).length) return
    const body: Record<string, unknown> = { categorie_id: f.categorie, libelle: f.libelle.trim(), montant_ht: ht, taux_tva: f.tva, timbre: Number(f.timbre) || 0, soumettre }
    if (f.date) body.date_charge = f.date
    if (f.fournisseur.trim()) body.fournisseur_nom = f.fournisseur.trim()
    if (f.piece.trim()) body.numero_piece = f.piece.trim()
    if (f.of !== null) body.of_id = f.of
    if (f.machine !== null) body.machine_id = f.machine
    if (f.echeance) body.date_echeance = f.echeance
    if (soumettre && f.payMode) {
      body.payer_mode = f.payMode
      if (f.compte !== null) body.compte_id = f.compte
      if (f.reference.trim()) body.reference_paiement = f.reference.trim()
    }
    try {
      if (f.fichier) {
        body.justificatif_base64 = await readBase64(f.fichier)
        body.justificatif_nom = f.fichier.name
        body.justificatif_type = f.fichier.type
      }
      await create.mutateAsync(body)
      onDone()
    } catch (x) {
      setErr((x as Error).message)
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(true) }} className="grid gap-4 sm:grid-cols-2" noValidate>
      <Field label={t('exp.form.category')} htmlFor="exp-cat">
        <SmartSelect id="exp-cat" options={categories} value={f.categorie} onChange={(v) => set('categorie', v === null ? null : Number(v))} />
        {errs.categorie && <p className="mt-1 text-sm text-danger">{errs.categorie}</p>}
      </Field>
      <Field label={t('exp.form.date')} htmlFor="exp-date">
        <DateInput id="exp-date" value={f.date} onChange={(e) => set('date', e.target.value)} className={inputCls} />
      </Field>
      <Field label={t('exp.form.label')} htmlFor="exp-libelle" className="sm:col-span-2">
        <input id="exp-libelle" value={f.libelle} onChange={(e) => set('libelle', e.target.value)} className={inputCls} />
        {errs.libelle && <p className="mt-1 text-sm text-danger">{errs.libelle}</p>}
      </Field>
      <Field label={t('exp.form.supplier')} htmlFor="exp-fourn">
        <SmartSelect id="exp-fourn" options={suppliers} value={f.fournisseur || null} clearable onChange={(v) => pickSupplier(v === null ? '' : String(v))} onCreate={(x) => set('fournisseur', x)} />
        {recalled && <p role="status" className="mt-1 text-sm text-muted">{t('exp.form.recalled', { numero: recalled })}</p>}
      </Field>
      <Field label={t('exp.form.piece')} htmlFor="exp-piece">
        <input id="exp-piece" value={f.piece} onChange={(e) => set('piece', e.target.value)} className={inputCls} />
      </Field>
      <div className="grid gap-4 sm:col-span-2 sm:grid-cols-4">
        <Field label={t('exp.form.ht')} htmlFor="exp-ht" className="sm:col-span-1">
          <input id="exp-ht" inputMode="decimal" value={f.ht} onChange={(e) => set('ht', e.target.value)} className={inputCls} />
          {errs.ht && <p className="mt-1 text-sm text-danger">{errs.ht}</p>}
        </Field>
        <Field label={t('exp.form.vat')} htmlFor="exp-tva">
          <SmartSelect id="exp-tva" options={TVA_RATES.map((r) => ({ value: r, label: `${r} %` }))} value={f.tva} onChange={(v) => set('tva', v === null ? 0 : Number(v))} />
        </Field>
        <Field label={t('exp.form.stamp')} htmlFor="exp-timbre">
          <input id="exp-timbre" inputMode="decimal" value={f.timbre} onChange={(e) => set('timbre', e.target.value)} className={inputCls} />
        </Field>
        <div>
          <p className="mb-1 block text-sm font-medium text-muted">{t('exp.form.ttc')}</p>
          <p data-testid="form-ttc" className="num rounded-md bg-surface-2 px-3 py-2 font-semibold">{money(ttc)}</p>
        </div>
      </div>
      <Field label={t('exp.form.of')} htmlFor="exp-of">
        <SmartSelect id="exp-of" options={ofs} value={f.of} clearable onChange={(v) => set('of', v === null ? null : Number(v))} />
      </Field>
      {canMachine && (
        <Field label={t('exp.form.machine')} htmlFor="exp-machine">
          <SmartSelect id="exp-machine" options={machineOpts} value={f.machine} clearable onChange={(v) => set('machine', v === null ? null : Number(v))} />
        </Field>
      )}
      <Field label={t('exp.form.due')} htmlFor="exp-due">
        <DateInput id="exp-due" value={f.echeance} onChange={(e) => set('echeance', e.target.value)} className={inputCls} />
      </Field>
      <Field label={t('exp.form.attachment')} htmlFor="exp-file" className="sm:col-span-2">
        <input id="exp-file" type="file" accept={RECEIPT_TYPES.join(",")} onChange={(e) => set('fichier', e.target.files?.[0] ?? null)} className="text-sm" />
        {errs.fichier && <p className="mt-1 text-sm text-danger">{errs.fichier}</p>}
      </Field>
      {canPay && (
        <>
          <Field label={t('exp.form.payNow')} htmlFor="exp-paymode">
            <SmartSelect id="exp-paymode" options={modeOpts} value={f.payMode} clearable placeholder={t('exp.form.payLater')} onChange={(v) => setF((s) => ({ ...s, payMode: (v as Mode | null) ?? null, compte: null }))} />
          </Field>
          {f.payMode && (
            <>
              <Field label={t('exp.pay.account')} htmlFor="exp-compte">
                <SmartSelect id="exp-compte" options={compteOpts} value={f.compte} clearable placeholder={t('exp.pay.defaultAccount')} onChange={(v) => set('compte', v === null ? null : Number(v))} />
              </Field>
              <Field label={t('exp.pay.reference')} htmlFor="exp-ref" className="sm:col-span-2">
                <input id="exp-ref" value={f.reference} onChange={(e) => set('reference', e.target.value)} className={inputCls} />
              </Field>
            </>
          )}
        </>
      )}
      {seuil !== undefined && <p className="text-sm text-muted sm:col-span-2">{t('exp.form.approvalHint', { amount: money(seuil) })}</p>}
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
      <div className="flex justify-end gap-3 border-t border-line pt-4 sm:col-span-2">
        <button type="button" onClick={() => void submit(false)} disabled={create.isPending} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3 disabled:opacity-60">{t('exp.form.draft')}</button>
        <button type="submit" disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('common.save')}</button>
      </div>
    </form>
  )
}
