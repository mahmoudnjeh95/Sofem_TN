import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Grid3x3, Printer, Save, Trash2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { useAuth } from '../../../auth/authContext'
import { api } from '../../../lib/api'
import { previewPdf } from '../../../lib/pdfViewer'
import { fmtDate, money } from '../../../lib/format'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { Field, inputCls } from '../../../components/Field'
import { DateInput } from '../../../components/DateInput'
import { useConfirm } from '../../../components/confirmContext'

type TypeEffet = 'CHEQUE' | 'TRAITE'
type Champ = { x: number; y: number; w: number; visible: boolean; taille?: number }
export type Gabarit = { largeur: number; hauteur: number; support: 'FORMAT' | 'A4'; decalage_x: number; decalage_y: number; taille: number; champs: Record<string, Champ> }
type GabaritRow = { id: number; nom: string; type_effet: TypeEffet; gabarit: Gabarit; par_defaut: boolean }
type Gabarits = { gabarits: GabaritRow[]; champs: Record<TypeEffet, Record<string, string>>; defauts: Record<TypeEffet, Gabarit> }
type AImprimer = {
  id: number; type_effet: TypeEffet; montant: number; numero?: string | null; echeance?: string | null; beneficiaire?: string | null
  paiement_numero: string; date_creation?: string | null; source_type: string; source_id: number; imprime: boolean
  tire_nom?: string; tire_adresse?: string; tire_rib?: string; domiciliation?: string
}
type Historique = { id: number; type_effet: TypeEffet; beneficiaire?: string | null; montant: number; echeance?: string | null; numero?: string | null; printed_at: string; printed_by_nom?: string | null }

type Form = {
  type_effet: TypeEffet; gabarit_id: number | null; montant: string; beneficiaire: string; lieu: string; date_creation: string; echeance: string
  tire_nom: string; tire_adresse: string; tire_rib: string; domiciliation: string; tireur: string; numero: string
  source_type: string | null; source_id: number | null
}
const emptyForm = (type_effet: TypeEffet = 'CHEQUE'): Form => ({
  type_effet, gabarit_id: null, montant: '', beneficiaire: '', lieu: '', date_creation: '', echeance: '',
  tire_nom: '', tire_adresse: '', tire_rib: '', domiciliation: '', tireur: '', numero: '', source_type: null, source_id: null,
})

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-60'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'
const th = 'pb-2 font-medium'

/** Finance › Chèques et traites: print a cheque or a bill of exchange on the bank's form, and set up
 *  where each field goes (layouts, calibrated with a grid sheet laid over a real form). */
export function EffectsPrintPage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const { session } = useAuth()
  const admin = session?.role === 'ADMIN'
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  const g = useQuery({ queryKey: ['effets-gabarits'], queryFn: () => api<Gabarits>('/api/effets/gabarits') })
  const todo = useQuery({ queryKey: ['effets-a-imprimer'], queryFn: () => api<AImprimer[]>('/api/effets/a-imprimer') })
  const hist = useQuery({ queryKey: ['effets-historique'], queryFn: () => api<Historique[]>('/api/effets/historique') })
  const [f, setF] = useState<Form>(emptyForm())
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }))
  const gabaritsOfType = (g.data?.gabarits ?? []).filter((x) => x.type_effet === f.type_effet)

  function fill(r: AImprimer) {
    setMsg(null)
    setF({
      ...emptyForm(r.type_effet), montant: String(r.montant), beneficiaire: r.beneficiaire ?? '', numero: r.numero ?? '',
      echeance: (r.echeance ?? '').slice(0, 10), date_creation: (r.date_creation ?? '').slice(0, 10),
      tire_nom: r.tire_nom ?? '', tire_adresse: r.tire_adresse ?? '', tire_rib: r.tire_rib ?? '', domiciliation: r.domiciliation ?? '',
      tireur: r.beneficiaire ?? '', source_type: r.source_type, source_id: r.source_id,
    })
    document.getElementById('effet-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function print(apercu: boolean) {
    setMsg(null)
    const montant = Number(f.montant.replace(',', '.'))
    if (!(montant > 0)) return setMsg({ ok: false, text: t('eff.amountRequired') })
    if (f.type_effet === 'TRAITE' && !f.echeance) return setMsg({ ok: false, text: t('eff.dueRequired') })
    setBusy(true)
    try {
      const body = {
        ...f, montant, gabarit_id: f.gabarit_id ?? undefined, date_creation: f.date_creation || undefined, echeance: f.echeance || undefined, apercu,
      }
      await previewPdf('/api/effets/imprimer', { body, title: t(f.type_effet === 'CHEQUE' ? 'eff.cheque' : 'eff.traite'), draft: apercu })
      if (!apercu) {
        await Promise.all([qc.invalidateQueries({ queryKey: ['effets-historique'] }), qc.invalidateQueries({ queryKey: ['effets-a-imprimer'] })])
        setMsg({ ok: true, text: t('eff.printed') })
      }
    } catch (x) {
      setMsg({ ok: false, text: (x as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const text = (k: keyof Form, label: string, extra?: string) => (
    <Field label={label} htmlFor={`eff-${k}`} className={extra}>
      <input id={`eff-${k}`} value={String(f[k] ?? '')} onChange={(e) => set(k, e.target.value as never)} className={inputCls} />
    </Field>
  )

  return (
    <div className="max-w-6xl">
      <PageHeader title={t('eff.title')} subtitle={t('eff.subtitle')} />
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mb-4 rounded-md px-4 py-3 ${msg.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{msg.text}</p>}

      <section aria-label={t('eff.toPrint')} className="rounded-xl border border-line bg-surface p-5">
        <h2 className="mb-3 text-base font-semibold">{t('eff.toPrint')}</h2>
        {todo.error ? <QueryError error={todo.error} onRetry={() => todo.refetch()} /> : (todo.data ?? []).length === 0 ? <p className="text-sm text-muted">{t('eff.nothing')}</p> : (
          <div className="overflow-x-auto"><table className="stack-phone w-full min-w-[40rem] text-start">
            <thead><tr className="text-sm text-muted"><th className={th}>{t('eff.type')}</th><th className={th}>{t('eff.payee')}</th><th className={th}>{t('eff.number')}</th><th className={th}>{t('eff.due')}</th><th className={`${th} text-end`}>{t('eff.amount')}</th><th className={th} /></tr></thead>
            <tbody>
              {(todo.data ?? []).map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="py-2">{t(r.type_effet === 'CHEQUE' ? 'eff.cheque' : 'eff.traite')}</td>
                  <td className="py-2">{r.beneficiaire ?? '—'}<span className="block text-xs text-muted">{r.paiement_numero}</span></td>
                  <td className="num py-2">{r.numero ?? '—'}</td>
                  <td className="num py-2">{fmtDate(r.echeance) || '—'}</td>
                  <td className="num py-2 text-end">{fmt(r.montant)}</td>
                  <td className="py-2 text-end"><button type="button" className={btn} onClick={() => fill(r)}><Printer size={16} aria-hidden />{r.imprime ? t('eff.reprint') : t('eff.prepare')}</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section id="effet-form" aria-label={t('eff.form')} className="mt-4 rounded-xl border border-line bg-surface p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{t('eff.form')}</h2>
          <div role="radiogroup" aria-label={t('eff.type')} className="flex gap-4">
            {(['CHEQUE', 'TRAITE'] as const).map((ty) => (
              <label key={ty} className="flex items-center gap-2"><input type="radio" name="eff-type" checked={f.type_effet === ty} onChange={() => setF({ ...f, type_effet: ty, gabarit_id: null })} className="accent-accent" />{t(ty === 'CHEQUE' ? 'eff.cheque' : 'eff.traite')}</label>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t('eff.layout')} htmlFor="eff-gab">
            <select id="eff-gab" value={f.gabarit_id ?? ''} onChange={(e) => set('gabarit_id', e.target.value ? Number(e.target.value) : null)} className={inputCls}>
              <option value="">{t('eff.layoutDefault')}</option>
              {gabaritsOfType.map((x) => <option key={x.id} value={x.id}>{x.nom}{x.par_defaut ? ' ★' : ''}</option>)}
            </select>
          </Field>
          <Field label={t('eff.amount')} htmlFor="eff-montant"><input id="eff-montant" inputMode="decimal" value={f.montant} onChange={(e) => set('montant', e.target.value)} className={`${inputCls} num`} /></Field>
          {text('beneficiaire', t('eff.payee'))}
          {text('lieu', t('eff.place'))}
          <Field label={t('eff.date')} htmlFor="eff-date"><DateInput id="eff-date" value={f.date_creation} onChange={(e) => set('date_creation', e.target.value)} className={inputCls} /></Field>
          {f.type_effet === 'TRAITE' && (
            <>
              <Field label={t('eff.due')} htmlFor="eff-due"><DateInput id="eff-due" value={f.echeance} onChange={(e) => set('echeance', e.target.value)} className={inputCls} /></Field>
              {text('tire_nom', t('eff.draweeName'))}
              {text('tire_adresse', t('eff.draweeAddress'))}
              {text('tire_rib', t('eff.draweeRib'))}
              {text('domiciliation', t('eff.bank'))}
              {text('tireur', t('eff.drawer'))}
              {text('numero', t('eff.number'))}
            </>
          )}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <button type="button" className={btn} disabled={busy} onClick={() => { setF(emptyForm(f.type_effet)); setMsg(null) }}>{t('eff.clear')}</button>
          <button type="button" className={btn} disabled={busy} onClick={() => print(true)}>{t('pdf.preview')}</button>
          <button type="button" className={primary} disabled={busy} onClick={() => print(false)}><Printer size={16} aria-hidden />{t('eff.print')}</button>
        </div>
        <p className="mt-2 text-xs text-muted">{t('eff.printHint')}</p>
      </section>

      {g.data && <GabaritEditor data={g.data} admin={admin} />}

      <section aria-label={t('eff.history')} className="mt-4 rounded-xl border border-line bg-surface p-5">
        <h2 className="mb-3 text-base font-semibold">{t('eff.history')}</h2>
        {(hist.data ?? []).length === 0 ? <p className="text-sm text-muted">{t('eff.noHistory')}</p> : (
          <ul className="divide-y divide-line text-sm">
            {(hist.data ?? []).map((h) => (
              <li key={h.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{t(h.type_effet === 'CHEQUE' ? 'eff.cheque' : 'eff.traite')} · {h.beneficiaire ?? '—'}</span>
                <span className="num">{fmt(h.montant)}</span>
                <span className="text-muted">{fmtDate(h.printed_at, true)} · {h.printed_by_nom || '—'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/** Layouts of the bank forms: position of every field (mm from the form's top-left corner) and the
 *  printer's offset, checked with the calibration sheet. Editing is for administrators. */
function GabaritEditor({ data, admin }: { data: Gabarits; admin: boolean }) {
  const { t } = useT()
  const ask = useConfirm()
  const qc = useQueryClient()
  const [type, setType] = useState<TypeEffet>('CHEQUE')
  const [id, setId] = useState<number | null>(null)
  const [nom, setNom] = useState('')
  const [parDefaut, setParDefaut] = useState(false)
  const [gab, setGab] = useState<Gabarit>(() => structuredClone(data.defauts.CHEQUE))
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const rows = data.gabarits.filter((x) => x.type_effet === type)
  const labels = data.champs[type]

  function load(nextType: TypeEffet, gid: number | null) {
    setMsg(null)
    setType(nextType)
    setId(gid)
    const row = data.gabarits.find((x) => x.id === gid)
    setNom(row?.nom ?? '')
    setParDefaut(row?.par_defaut ?? false)
    setGab(structuredClone(row?.gabarit ?? data.defauts[nextType]))
  }
  const save = useMutation({
    mutationFn: () => {
      const body = { nom: nom.trim(), type_effet: type, gabarit: gab, par_defaut: parDefaut }
      return id ? api<GabaritRow>(`/api/effets/gabarits/${id}`, { method: 'PUT', body }) : api<GabaritRow>('/api/effets/gabarits', { body })
    },
    onSuccess: async (r) => { await qc.invalidateQueries({ queryKey: ['effets-gabarits'] }); setId(r.id); setMsg({ ok: true, text: t('eff.layoutSaved') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  const del = useMutation({
    mutationFn: () => api(`/api/effets/gabarits/${id}`, { method: 'DELETE' }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['effets-gabarits'] }); load(type, null) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  async function calibrate() {
    setMsg(null)
    try { await previewPdf('/api/effets/calibrage', { body: { type_effet: type, gabarit: gab }, title: t('eff.calibration'), draft: true }) }
    catch (x) { setMsg({ ok: false, text: (x as Error).message }) }
  }

  const numField = (label: string, v: number, on: (n: number) => void, idf: string, step = '0.5') => (
    <Field label={label} htmlFor={idf}><input id={idf} type="number" step={step} value={v} disabled={!admin} onChange={(e) => on(Number(e.target.value))} className={`${inputCls} num`} /></Field>
  )
  const champs = useMemo(() => Object.keys(labels ?? {}), [labels])
  const setChamp = (k: string, patch: Partial<Champ>) => setGab((g) => ({ ...g, champs: { ...g.champs, [k]: { ...g.champs[k], ...patch } } }))

  return (
    <section aria-label={t('eff.layouts')} className="mt-4 rounded-xl border border-line bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{t('eff.layouts')}</h2>
          <p className="text-sm text-muted">{t('eff.layoutsHelp')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={t('eff.type')} value={type} onChange={(e) => load(e.target.value as TypeEffet, null)} className={`${inputCls} w-auto`}>
            <option value="CHEQUE">{t('eff.cheque')}</option><option value="TRAITE">{t('eff.traite')}</option>
          </select>
          <select aria-label={t('eff.layout')} value={id ?? ''} onChange={(e) => load(type, e.target.value ? Number(e.target.value) : null)} className={`${inputCls} w-auto`}>
            <option value="">{admin ? t('eff.newLayout') : t('eff.layoutDefault')}</option>
            {rows.map((x) => <option key={x.id} value={x.id}>{x.nom}{x.par_defaut ? ' ★' : ''}</option>)}
          </select>
        </div>
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mb-3 rounded-md px-3 py-2 text-sm ${msg.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{msg.text}</p>}
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {admin && <Field label={t('eff.layoutName')} htmlFor="gab-nom" className="sm:col-span-2"><input id="gab-nom" maxLength={100} value={nom} onChange={(e) => setNom(e.target.value)} className={inputCls} /></Field>}
        {admin && <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={parDefaut} onChange={(e) => setParDefaut(e.target.checked)} className="size-4 accent-accent" />{t('eff.layoutIsDefault')}</label>}
        <Field label={t('eff.support')} htmlFor="gab-support">
          <select id="gab-support" value={gab.support} disabled={!admin} onChange={(e) => setGab({ ...gab, support: e.target.value as Gabarit['support'] })} className={inputCls}>
            <option value="FORMAT">{t('eff.supportFormat')}</option><option value="A4">{t('eff.supportA4')}</option>
          </select>
        </Field>
        {numField(t('eff.width'), gab.largeur, (n) => setGab({ ...gab, largeur: n }), 'gab-w', '1')}
        {numField(t('eff.height'), gab.hauteur, (n) => setGab({ ...gab, hauteur: n }), 'gab-h', '1')}
        {numField(t('eff.offsetX'), gab.decalage_x, (n) => setGab({ ...gab, decalage_x: n }), 'gab-dx')}
        {numField(t('eff.offsetY'), gab.decalage_y, (n) => setGab({ ...gab, decalage_y: n }), 'gab-dy')}
        {numField(t('eff.fontSize'), gab.taille, (n) => setGab({ ...gab, taille: n }), 'gab-size')}
      </div>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[34rem] text-start text-sm">
        <thead><tr className="text-muted"><th className={th}>{t('eff.field')}</th><th className={th}>X</th><th className={th}>Y</th><th className={th}>{t('eff.fieldWidth')}</th><th className={th}>{t('eff.printed')}</th></tr></thead>
        <tbody>
          {champs.map((k) => {
            const c = gab.champs[k] ?? { x: 0, y: 0, w: 30, visible: false }
            const cell = (key: 'x' | 'y' | 'w') => <input aria-label={`${labels[k]} ${key}`} type="number" step="0.5" value={c[key]} disabled={!admin} onChange={(e) => setChamp(k, { [key]: Number(e.target.value) })} className={`${inputCls} num w-24 py-1`} />
            return (
              <tr key={k} className="border-t border-line">
                <td className="py-1">{labels[k]}</td><td className="py-1">{cell('x')}</td><td className="py-1">{cell('y')}</td><td className="py-1">{cell('w')}</td>
                <td className="py-1"><input type="checkbox" aria-label={`${labels[k]} ${t('eff.printed')}`} checked={c.visible} disabled={!admin} onChange={(e) => setChamp(k, { visible: e.target.checked })} className="size-4 accent-accent" /></td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      <div className="mt-4 flex flex-wrap justify-end gap-3">
        {admin && id && <button type="button" className={`${btn} me-auto text-danger`} disabled={del.isPending} onClick={async () => { if (await ask({ message: t('eff.layoutDeleteAsk', { nom }), confirmLabel: t('eff.layoutDelete') })) del.mutate() }}><Trash2 size={16} aria-hidden />{t('eff.layoutDelete')}</button>}
        <button type="button" className={btn} onClick={calibrate}><Grid3x3 size={16} aria-hidden />{t('eff.calibration')}</button>
        {admin && <button type="button" className={primary} disabled={save.isPending || !nom.trim()} onClick={() => { setMsg(null); save.mutate() }}><Save size={16} aria-hidden />{t('common.save')}</button>}
      </div>
      <p className="mt-2 text-xs text-muted">{t('eff.calibrationHelp')}</p>
    </section>
  )
}
