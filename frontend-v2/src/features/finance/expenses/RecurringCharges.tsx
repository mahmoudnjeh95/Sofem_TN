import { useMemo, useState } from 'react'
import { Pencil, Plus, Repeat } from 'lucide-react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { isoToday } from '../../../lib/dates'
import { money } from '../../../lib/format'
import { optionsFrom } from '../../../lib/options'
import {
  type Charge, PERIODICITES, type Recurrente, TVA_RATES, ttcOf, useCategories, useGenererRecurrentes, useRecurrentes, useSaveRecurrente,
} from './api'

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-accent disabled:opacity-60'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
const danger = 'rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg disabled:opacity-60'

/** "2027-02" → "02/2027" */
const ym = (s?: string | null) => (s ? `${s.slice(5, 7)}/${s.slice(0, 4)}` : '')

type F = {
  libelle: string; categorie: number | null; fournisseur: string; ht: string; tva: number; timbre: string
  periodicite: number; jour: string; debut: string; fin: string; actif: boolean
}
const fromRec = (r?: Recurrente): F => r
  ? { libelle: r.libelle, categorie: r.categorie_id, fournisseur: r.fournisseur_nom ?? '', ht: String(r.montant_ht), tva: Number(r.taux_tva), timbre: r.timbre ? String(r.timbre) : '',
      periodicite: r.periodicite, jour: String(r.jour_echeance), debut: r.mois_debut ?? '', fin: r.mois_fin ?? '', actif: r.actif }
  : { libelle: '', categorie: null, fournisseur: '', ht: '', tva: 19, timbre: '', periodicite: 1, jour: '5', debut: isoToday().slice(0, 7), fin: '', actif: true }

type Props = { charges: Charge[]; canEdit: boolean }

/** Fixed / recurring charges (rent, insurance, leasing…): each one falls due every N months; the month's expenses are generated from them. */
export function RecurringCharges({ charges, canEdit }: Props) {
  const { t } = useT()
  const recs = useRecurrentes()
  const gen = useGenererRecurrentes()
  const [mois, setMois] = useState(isoToday().slice(0, 7))
  const [editing, setEditing] = useState<Recurrente | 'new' | null>(null)
  const perLabel = (n: number) => t(`exp.rec.every.${n}`, { defaultValue: t('exp.rec.everyN', { n }) })
  const rows = recs.data ?? []
  const dueThisMonth = rows.filter((r) => r.actif && r.prochaine_periode === mois).length

  if (editing) {
    return <RecurrenteForm key={editing === 'new' ? 'new' : editing.id} rec={editing === 'new' ? undefined : editing} charges={charges} onDone={() => setEditing(null)} />
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">{t('exp.rec.intro')}</p>

      <section className="space-y-3 rounded-md border border-line p-4">
        <h3 className="font-semibold">{t('exp.rec.generateTitle')}</h3>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('exp.rec.month')} htmlFor="rec-gen-mois">
            <input id="rec-gen-mois" type="month" value={mois} onChange={(e) => { setMois(e.target.value); gen.reset() }} className={inputCls} />
          </Field>
          <button type="button" className={primary} disabled={!mois || gen.isPending} onClick={() => gen.mutate(mois)}>{t('exp.rec.generate')}</button>
        </div>
        {gen.data && <p role="status" className="text-sm">{gen.data.creees.length ? t('exp.rec.generated', { count: gen.data.creees.length, list: gen.data.creees.join(', ') }) : t('exp.rec.nothing')}</p>}
        {gen.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{gen.error.message}</p>}
        {!gen.data && mois === isoToday().slice(0, 7) && dueThisMonth > 0 && <p className="text-sm text-muted">{t('exp.rec.dueHint', { count: dueThisMonth })}</p>}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">{t('exp.rec.listTitle')}</h3>
          {canEdit && <button type="button" className={btn} onClick={() => setEditing('new')}><Plus size={16} aria-hidden />{t('exp.rec.add')}</button>}
        </div>
        {recs.error && <p role="alert" className="text-danger">{recs.error.message}</p>}
        {recs.isLoading && <p className="text-sm text-muted">{t('common.loading')}</p>}
        {!recs.isLoading && rows.length === 0 && <p className="text-sm text-muted">{t('exp.rec.empty')}</p>}
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} data-testid={`rec-${r.id}`} className={`rounded-md border border-line p-3 ${r.actif ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{r.libelle}</p>
                  <p className="text-xs text-muted">{[r.categorie_nom, r.fournisseur_nom].filter(Boolean).join(' · ')}</p>
                  <p className="mt-1 inline-flex items-center gap-1 text-sm"><Repeat size={14} aria-hidden />{perLabel(r.periodicite)}
                    <span className="text-muted">· {t('exp.rec.dueDay', { day: r.jour_echeance })}</span></p>
                  <p className="text-xs text-muted">
                    {!r.actif ? t('exp.rec.inactive') : r.prochaine_periode ? t('exp.rec.next', { month: ym(r.prochaine_periode) }) : t('exp.rec.ended')}
                    {r.mois_fin && r.actif ? ` · ${t('exp.rec.until', { month: ym(r.mois_fin) })}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="num font-semibold">{money(r.montant_ttc)}</span>
                  {canEdit && <button type="button" className={btn} aria-label={t('exp.rec.edit', { name: r.libelle })} onClick={() => setEditing(r)}><Pencil size={14} aria-hidden />{t('exp.rec.editBtn')}</button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function RecurrenteForm({ rec, charges, onDone }: { rec?: Recurrente; charges: Charge[]; onDone: () => void }) {
  const { t } = useT()
  const cats = useCategories()
  const save = useSaveRecurrente()
  const [f, setF] = useState<F>(() => fromRec(rec))
  const [errs, setErrs] = useState<Partial<Record<'libelle' | 'categorie' | 'ht' | 'jour' | 'fin', string>>>({})
  const [confirmDel, setConfirmDel] = useState(false)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const categories = useMemo(() => (cats.data ?? []).filter((c) => c.actif || c.id === f.categorie).map((c) => ({ value: c.id, label: c.nom })), [cats.data, f.categorie])
  const suppliers = useMemo(() => optionsFrom(charges.map((c) => c.fournisseur_nom)), [charges])
  const ht = Number(f.ht) || 0
  const jour = Number(f.jour)

  function submit() {
    const e: typeof errs = {}
    if (f.libelle.trim().length < 3) e.libelle = t('exp.form.labelRequired')
    if (f.categorie === null) e.categorie = t('exp.form.categoryRequired')
    if (!(ht > 0)) e.ht = t('exp.form.htRequired')
    if (!(Number.isInteger(jour) && jour >= 1 && jour <= 28)) e.jour = t('exp.rec.dayRange')
    if (f.debut && f.fin && f.fin < f.debut) e.fin = t('exp.rec.endBeforeStart')
    setErrs(e)
    if (Object.keys(e).length) return
    const body: Record<string, unknown> = {
      libelle: f.libelle.trim(), categorie_id: f.categorie, montant_ht: ht, taux_tva: f.tva, timbre: Number(f.timbre) || 0,
      periodicite: f.periodicite, jour_echeance: jour, mois_debut: f.debut || null, mois_fin: f.fin || null, actif: f.actif,
    }
    if (f.fournisseur.trim()) body.fournisseur_nom = f.fournisseur.trim()
    save.mutate({ id: rec?.id, body }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit() }} className="grid gap-4 sm:grid-cols-2" noValidate>
      <h3 className="font-semibold sm:col-span-2">{rec ? t('exp.rec.editTitle') : t('exp.rec.addTitle')}</h3>
      <Field label={t('exp.form.label')} htmlFor="rec-libelle" className="sm:col-span-2">
        <input id="rec-libelle" value={f.libelle} onChange={(e) => set('libelle', e.target.value)} placeholder={t('exp.rec.labelPlaceholder')} className={inputCls} />
        {errs.libelle && <p className="mt-1 text-sm text-danger">{errs.libelle}</p>}
      </Field>
      <Field label={t('exp.form.category')} htmlFor="rec-cat">
        <SmartSelect id="rec-cat" options={categories} value={f.categorie} onChange={(v) => set('categorie', v === null ? null : Number(v))} />
        {errs.categorie && <p className="mt-1 text-sm text-danger">{errs.categorie}</p>}
      </Field>
      <Field label={t('exp.form.supplier')} htmlFor="rec-fourn">
        <SmartSelect id="rec-fourn" options={suppliers} value={f.fournisseur || null} clearable onChange={(v) => set('fournisseur', v === null ? '' : String(v))} onCreate={(x) => set('fournisseur', x)} />
      </Field>
      <div className="grid gap-4 sm:col-span-2 sm:grid-cols-4">
        <Field label={t('exp.form.ht')} htmlFor="rec-ht">
          <input id="rec-ht" inputMode="decimal" value={f.ht} onChange={(e) => set('ht', e.target.value)} className={inputCls} />
          {errs.ht && <p className="mt-1 text-sm text-danger">{errs.ht}</p>}
        </Field>
        <Field label={t('exp.form.vat')} htmlFor="rec-tva">
          <SmartSelect id="rec-tva" options={TVA_RATES.map((r) => ({ value: r, label: `${r} %` }))} value={f.tva} onChange={(v) => set('tva', v === null ? 0 : Number(v))} />
        </Field>
        <Field label={t('exp.form.stamp')} htmlFor="rec-timbre">
          <input id="rec-timbre" inputMode="decimal" value={f.timbre} onChange={(e) => set('timbre', e.target.value)} className={inputCls} />
        </Field>
        <div>
          <p className="mb-1 block text-sm font-medium text-muted">{t('exp.form.ttc')}</p>
          <p className="num rounded-md bg-surface-2 px-3 py-2 font-semibold">{money(ttcOf(ht, f.tva, Number(f.timbre) || 0))}</p>
        </div>
      </div>
      <Field label={t('exp.rec.frequency')} htmlFor="rec-per">
        <SmartSelect id="rec-per" options={PERIODICITES.map((n) => ({ value: n, label: t(`exp.rec.every.${n}`) }))} value={f.periodicite} onChange={(v) => set('periodicite', v === null ? 1 : Number(v))} />
      </Field>
      <Field label={t('exp.rec.day')} htmlFor="rec-jour">
        <input id="rec-jour" inputMode="numeric" value={f.jour} onChange={(e) => set('jour', e.target.value)} className={inputCls} />
        {errs.jour && <p className="mt-1 text-sm text-danger">{errs.jour}</p>}
      </Field>
      <Field label={t('exp.rec.start')} htmlFor="rec-debut">
        <input id="rec-debut" type="month" value={f.debut} onChange={(e) => set('debut', e.target.value)} className={inputCls} />
      </Field>
      <Field label={t('exp.rec.end')} htmlFor="rec-fin">
        <input id="rec-fin" type="month" value={f.fin} onChange={(e) => set('fin', e.target.value)} className={inputCls} />
        {errs.fin && <p className="mt-1 text-sm text-danger">{errs.fin}</p>}
      </Field>
      <p className="text-sm text-muted sm:col-span-2">{t('exp.rec.startHint')}</p>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={f.actif} onChange={(e) => set('actif', e.target.checked)} />{t('exp.rec.active')}
      </label>
      {save.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{save.error.message}</p>}
      <div className="flex flex-wrap justify-between gap-3 border-t border-line pt-4 sm:col-span-2">
        <div>
          {rec && !confirmDel && <button type="button" className={danger} onClick={() => setConfirmDel(true)}>{t('exp.rec.delete')}</button>}
          {rec && confirmDel && (
            <button type="button" className={danger} disabled={save.isPending} onClick={() => save.mutate({ id: rec.id, remove: true }, { onSuccess: onDone })}>{t('exp.rec.deleteConfirm')}</button>
          )}
        </div>
        <div className="flex gap-3">
          <button type="button" onClick={onDone} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
          <button type="submit" disabled={save.isPending} className={primary}>{save.isPending ? t('common.saving') : t('common.save')}</button>
        </div>
      </div>
    </form>
  )
}
