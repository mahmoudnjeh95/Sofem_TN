import { useMemo, useState } from 'react'
import { useT } from '../../../i18n'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { parseNumber } from '../../../components/line-grid/gridLogic'
import { isoToday } from '../../../lib/dates'
import { money } from '../../../lib/format'
import { useClients, useSettingsFlat } from '../../../lib/queries'
import { amountOk, motifOk, REMB_METHODS, r3, RETENUE_RATES, retenueAmount, retenueBase } from './adjustLogic'
import { useClientAvances, useClientAvoirs, useComptes, useCreateAbandon, useCreateRemb, useCreateRetenue, useOpenFactures, useRetenues, type OpenFacture } from './adjustApi'
import { Alert, btn, primary } from './parts'
import { DateInput } from '../../../components/DateInput'

type Common = { open: boolean; onOpenChange: (o: boolean) => void; clientId?: number | null; onCreated?: (msg: string) => void }
const reste = (f: OpenFacture) => Number(f.reste_a_payer) || 0
const numStr = (n: number) => String(n)

function useInvoiceOptions(open: boolean, clientId: number | null | undefined, keep: (f: OpenFacture) => boolean) {
  const { i18n } = useT()
  const q = useOpenFactures(open)
  const rows = useMemo(() => (q.data ?? []).filter((f) => reste(f) > 0.0005 && f.statut !== 'ANNULEE' && (clientId == null || f.client_id === clientId) && keep(f)), [q.data, clientId, keep])
  const options = rows.map((f) => ({ value: f.id, label: `${f.numero} · ${f.client_name ?? ''} · ${money(reste(f), 'TND', i18n.language)}`, keywords: [f.client_name ?? '', f.numero] }))
  return { rows, options, loading: q.isLoading }
}

function Footer({ onClose, formId, pending, label }: { onClose: () => void; formId: string; pending: boolean; label: string }) {
  const { t } = useT()
  return <><button type="button" onClick={onClose} className={btn}>{t('common.cancel')}</button><button type="submit" form={formId} disabled={pending} className={primary}>{pending ? t('common.saving') : label}</button></>
}

// ── Retenue ──────────────────────────────────────────────────────
export function NewRetenueDrawer({ open, onOpenChange, clientId, onCreated }: Common) {
  const { t, i18n } = useT()
  const retenues = useRetenues()
  const settings = useSettingsFlat()
  const create = useCreateRetenue()
  const taken = useMemo(() => new Set((retenues.data ?? []).filter((r) => r.statut !== 'ANNULE').map((r) => r.facture_id)), [retenues.data])
  const keep = useMemo(() => (f: OpenFacture) => !taken.has(f.id), [taken])
  const inv = useInvoiceOptions(open, clientId, keep)
  const defRate = Number(settings.data?.retenue_source_taux) || 1
  const [fid, setFid] = useState<number | null>(null)
  const [taux, setTaux] = useState<number | null>(null)
  const [mTouched, setMTouched] = useState<string | null>(null)
  const [cert, setCert] = useState('')
  const [dateCert, setDateCert] = useState(isoToday())
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState('')
  const f = inv.rows.find((x) => x.id === fid) ?? null
  const rate = taux ?? defRate
  const rates = useMemo(() => [...new Set([...RETENUE_RATES, defRate])].sort((a, b) => a - b).map((r) => ({ value: r, label: `${r} %` })), [defRate])
  const computed = f ? retenueAmount(Number(f.montant_ttc), Number(f.timbre), rate) : 0
  const montantStr = mTouched ?? (f ? numStr(computed) : '')
  const montant = r3(parseNumber(montantStr) ?? 0)
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const close = () => onOpenChange(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (!f) return setErr(t('vadj.ret.needInvoice'))
    if (!amountOk(montant, reste(f))) return setErr(t('vadj.ret.badAmount', { max: fmt(reste(f)) }))
    const body: Parameters<typeof create.mutateAsync>[0] = { facture_id: f.id, taux: rate, montant }
    if (cert.trim()) { body.numero_certificat = cert.trim(); if (dateCert) body.date_certificat = dateCert }
    if (notes.trim()) body.notes = notes.trim()
    try { await create.mutateAsync(body); setFid(null); setMTouched(null); setCert(''); setNotes(''); close(); onCreated?.(t('vadj.ret.created')) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={t('vadj.ret.new')} width="max-w-xl" footer={<Footer onClose={close} formId="vadj-ret-form" pending={create.isPending} label={t('common.save')} />}>
      {open && (
        <form id="vadj-ret-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <Field label={t('vadj.invoice')} htmlFor="vr-fac" className="sm:col-span-2"><SmartSelect id="vr-fac" options={inv.options} value={fid} loading={inv.loading} onChange={(v) => { setFid(v === null ? null : Number(v)); setMTouched(null) }} /></Field>
          <Field label={t('vadj.ret.rate')} htmlFor="vr-taux"><SmartSelect id="vr-taux" options={rates} value={rate} onChange={(v) => { setTaux(v === null ? null : Number(v)); setMTouched(null) }} /></Field>
          <Field label={t('vadj.ret.base')} htmlFor="vr-base"><output id="vr-base" className={`${inputCls} num block`}>{f ? fmt(retenueBase(Number(f.montant_ttc), Number(f.timbre))) : '—'}</output></Field>
          <Field label={t('vadj.amount')} htmlFor="vr-montant"><input id="vr-montant" inputMode="decimal" value={montantStr} onChange={(e) => setMTouched(e.target.value)} className={`${inputCls} num`} />{f && <p className="mt-1 text-sm text-muted">{t('vadj.max', { max: fmt(reste(f)) })}</p>}</Field>
          <Field label={t('vadj.ret.certificate')} htmlFor="vr-cert"><input id="vr-cert" value={cert} onChange={(e) => setCert(e.target.value)} className={inputCls} /></Field>
          <Field label={t('vadj.ret.certDate')} htmlFor="vr-date"><DateInput id="vr-date" value={dateCert} onChange={(e) => setDateCert(e.target.value)} className={inputCls} /></Field>
          <Field label={t('vadj.notes')} htmlFor="vr-notes" className="sm:col-span-2"><textarea id="vr-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
          <p className="text-sm text-muted sm:col-span-2">{t('vadj.ret.hint')}</p>
          {err && <div className="sm:col-span-2"><Alert>{err}</Alert></div>}
        </form>
      )}
    </Drawer>
  )
}

// ── Abandon ──────────────────────────────────────────────────────
const abandonable = (f: OpenFacture) => f.statut !== 'BROUILLON'
export function NewAbandonDrawer({ open, onOpenChange, clientId, onCreated }: Common) {
  const { t, i18n } = useT()
  const create = useCreateAbandon()
  const inv = useInvoiceOptions(open, clientId, abandonable)
  const [fid, setFid] = useState<number | null>(null)
  const [mTouched, setMTouched] = useState<string | null>(null)
  const [motif, setMotif] = useState('')
  const [err, setErr] = useState('')
  const f = inv.rows.find((x) => x.id === fid) ?? null
  const montantStr = mTouched ?? (f ? numStr(r3(reste(f))) : '')
  const montant = r3(parseNumber(montantStr) ?? 0)
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const close = () => onOpenChange(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (!f) return setErr(t('vadj.ret.needInvoice'))
    if (!amountOk(montant, reste(f))) return setErr(t('vadj.ret.badAmount', { max: fmt(reste(f)) }))
    if (!motifOk(motif)) return setErr(t('vadj.cancel.reasonShort'))
    try { await create.mutateAsync({ factureId: f.id, montant, motif: motif.trim() }); setFid(null); setMTouched(null); setMotif(''); close(); onCreated?.(t('vadj.ab.created')) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={t('vadj.ab.new')} width="max-w-xl" footer={<Footer onClose={close} formId="vadj-ab-form" pending={create.isPending} label={t('vadj.ab.submit')} />}>
      {open && (
        <form id="vadj-ab-form" onSubmit={submit} className="space-y-4" noValidate>
          <Field label={t('vadj.invoice')} htmlFor="va-fac"><SmartSelect id="va-fac" options={inv.options} value={fid} loading={inv.loading} onChange={(v) => { setFid(v === null ? null : Number(v)); setMTouched(null) }} /></Field>
          <Field label={t('vadj.amount')} htmlFor="va-montant"><input id="va-montant" inputMode="decimal" value={montantStr} onChange={(e) => setMTouched(e.target.value)} className={`${inputCls} num`} />{f && <p className="mt-1 text-sm text-muted">{t('vadj.max', { max: fmt(reste(f)) })}</p>}</Field>
          <Field label={t('vadj.ab.reason')} htmlFor="va-motif"><textarea id="va-motif" rows={2} value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} /></Field>
          <p className="text-sm text-muted">{t('vadj.ab.hint')}</p>
          {err && <Alert>{err}</Alert>}
        </form>
      )}
    </Drawer>
  )
}

// ── Remboursement ────────────────────────────────────────────────
export function NewRemboursementDrawer({ open, onOpenChange, clientId, onCreated }: Common) {
  const { t, i18n } = useT()
  const clients = useClients()
  const create = useCreateRemb()
  const comptes = useComptes(open)
  const [cid, setCid] = useState<number | null>(clientId ?? null)
  const [kind, setKind] = useState<'AVOIR' | 'AVANCE'>('AVOIR')
  const [src, setSrc] = useState<number | null>(null)
  const [mTouched, setMTouched] = useState<string | null>(null)
  const [methode, setMethode] = useState('VIREMENT')
  const [date, setDate] = useState(isoToday())
  const [reference, setReference] = useState('')
  const [compte, setCompte] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState('')
  const avoirs = useClientAvoirs(open ? cid : null)
  const avances = useClientAvances(open ? cid : null)
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const sources = useMemo(() => kind === 'AVOIR'
    ? (avoirs.data ?? []).filter((a) => a.statut === 'VALIDE' && Number(a.disponible) > 0.0005).map((a) => ({ id: a.id, numero: a.numero, dispo: Number(a.disponible) }))
    : (avances.data ?? []).filter((a) => Number(a.montant_avance) > 0.0005).map((a) => ({ id: a.id, numero: a.numero, dispo: Number(a.montant_avance) })), [kind, avoirs.data, avances.data])
  const cur = sources.find((s) => s.id === src) ?? null
  const montantStr = mTouched ?? (cur ? numStr(r3(cur.dispo)) : '')
  const montant = r3(parseNumber(montantStr) ?? 0)
  const close = () => onOpenChange(false)
  const clientOptions = (clients.data ?? []).map((c) => ({ value: c.id, label: c.nom, hint: c.code ?? undefined }))
  const sourceOptions = sources.map((s) => ({ value: s.id, label: `${s.numero} · ${fmt(s.dispo)}` }))
  const kinds = (['AVOIR', 'AVANCE'] as const).map((k) => ({ value: k, label: t(`vadj.rb.kind.${k}`) }))
  const methods = REMB_METHODS.map((m) => ({ value: m, label: t(`vadj.rb.method.${m}`) }))
  const accounts = (comptes.data?.comptes ?? []).filter((c) => c.actif).map((c) => ({ value: c.id, label: c.nom, group: c.type }))

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (cid == null) return setErr(t('vadj.rb.needClient'))
    if (!cur) return setErr(t('vadj.rb.needSource'))
    if (!amountOk(montant, cur.dispo)) return setErr(t('vadj.rb.badAmount', { max: fmt(cur.dispo) }))
    const body: Parameters<typeof create.mutateAsync>[0] = { client_id: cid, montant, methode, date_remboursement: date || isoToday() }
    if (kind === 'AVOIR') body.avoir_id = cur.id; else body.encaissement_id = cur.id
    if (reference.trim()) body.reference = reference.trim()
    if (notes.trim()) body.notes = notes.trim()
    if (compte != null) body.compte_id = compte
    try { await create.mutateAsync(body); setSrc(null); setMTouched(null); setReference(''); setNotes(''); close(); onCreated?.(t('vadj.rb.created')) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={t('vadj.rb.new')} width="max-w-xl" footer={<Footer onClose={close} formId="vadj-rb-form" pending={create.isPending} label={t('vadj.rb.submit')} />}>
      {open && (
        <form id="vadj-rb-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <Field label={t('vadj.client')} htmlFor="vb-client" className="sm:col-span-2"><SmartSelect id="vb-client" options={clientOptions} value={cid} loading={clients.isLoading} disabled={clientId != null} onChange={(v) => { setCid(v === null ? null : Number(v)); setSrc(null); setMTouched(null) }} /></Field>
          <Field label={t('vadj.rb.kind')} htmlFor="vb-kind"><SmartSelect id="vb-kind" options={kinds} value={kind} onChange={(v) => { setKind(v === 'AVANCE' ? 'AVANCE' : 'AVOIR'); setSrc(null); setMTouched(null) }} /></Field>
          <Field label={t('vadj.rb.source')} htmlFor="vb-src"><SmartSelect id="vb-src" options={sourceOptions} value={src} loading={avoirs.isLoading || avances.isLoading} onChange={(v) => { setSrc(v === null ? null : Number(v)); setMTouched(null) }} /></Field>
          <Field label={t('vadj.amount')} htmlFor="vb-montant"><input id="vb-montant" inputMode="decimal" value={montantStr} onChange={(e) => setMTouched(e.target.value)} className={`${inputCls} num`} />{cur && <p className="mt-1 text-sm text-muted">{t('vadj.max', { max: fmt(cur.dispo) })}</p>}</Field>
          <Field label={t('vadj.rb.methodLabel')} htmlFor="vb-method"><SmartSelect id="vb-method" options={methods} value={methode} onChange={(v) => setMethode(v === null ? 'VIREMENT' : String(v))} /></Field>
          <Field label={t('vadj.date')} htmlFor="vb-date"><DateInput id="vb-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
          <Field label={t('vadj.rb.account')} htmlFor="vb-compte"><SmartSelect id="vb-compte" options={accounts} value={compte} clearable loading={comptes.isLoading} onChange={(v) => setCompte(v === null ? null : Number(v))} /></Field>
          <Field label={t('vadj.rb.reference')} htmlFor="vb-ref" className="sm:col-span-2"><input id="vb-ref" value={reference} onChange={(e) => setReference(e.target.value)} className={inputCls} /></Field>
          <Field label={t('vadj.notes')} htmlFor="vb-notes" className="sm:col-span-2"><textarea id="vb-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
          {err && <div className="sm:col-span-2"><Alert>{err}</Alert></div>}
        </form>
      )}
    </Drawer>
  )
}
