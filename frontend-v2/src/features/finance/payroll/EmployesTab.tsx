import { useMemo, useState } from 'react'
import { Plus, Users } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { api } from '../../../lib/api'
import { money } from '../../../lib/format'
import { MODES, isChief, useEmployes, type Employe } from './api'
import { alertCls, btn, btnPrimary, okCls } from './Panels'
import { DateInput } from '../../../components/DateInput'

type Op = { id: number; nom: string; prenom?: string | null }
type F = { matricule: string; nom: string; prenom: string; poste: string; operateur: number | null; cin: string; cnss: string; hired: string; base: string; mode: string; rib: string; actif: boolean; chef: boolean; enfants: string }
const FORM = 'pay-emp-form'
const empty = (): F => ({ matricule: '', nom: '', prenom: '', poste: '', operateur: null, cin: '', cnss: '', hired: '', base: '0', mode: 'VIREMENT', rib: '', actif: true, chef: false, enfants: '0' })
const from = (e: Employe): F => ({ matricule: e.matricule, nom: e.nom, prenom: e.prenom ?? '', poste: e.poste ?? '', operateur: e.operateur_id ?? null, cin: e.cin ?? '', cnss: e.cnss ?? '', hired: (e.date_embauche ?? '').slice(0, 10), base: String(e.salaire_base ?? 0), mode: e.mode_paiement, rib: e.rib ?? '', actif: e.actif, chef: !!e.chef_famille, enfants: String(e.nb_enfants ?? 0) })

export function EmployesTab() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const chief = isChief()
  const { data, isLoading, error, refetch } = useEmployes()
  const ops = useQuery({ queryKey: ['operateurs'], queryFn: () => api<Op[]>('/api/operateurs'), enabled: chief })
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<Employe | null>(null)
  const [f, setF] = useState<F>(empty())
  const [err, setErr] = useState('')
  const [fe, setFe] = useState<{ nom?: string; base?: string }>({})
  const [note, setNote] = useState('')
  const [warn, setWarn] = useState('')
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['paie'] })
  const $ = (n: number) => money(n, 'TND', i18n.language)

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { nom: f.nom.trim(), salaire_base: Number(f.base), mode_paiement: f.mode, actif: f.actif, chef_famille: f.chef, nb_enfants: Math.max(0, Math.trunc(Number(f.enfants) || 0)) }
      const opt: [string, string][] = [['matricule', f.matricule.trim()], ['prenom', f.prenom.trim()], ['poste', f.poste.trim()], ['cin', f.cin.trim()], ['cnss', f.cnss.trim()], ['date_embauche', f.hired], ['rib', f.rib.trim()]]
      for (const [k, v] of opt) if (v) body[k] = v
      if (f.operateur !== null) body.operateur_id = f.operateur
      return api<{ warnings?: string[] }>(cur ? `/api/paie/employes/${cur.id}` : '/api/paie/employes', { method: cur ? 'PUT' : 'POST', body })
    },
    onSuccess: refresh,
  })
  const importOps = useMutation({ mutationFn: () => api<{ crees: number }>('/api/paie/employes/depuis-operateurs', { method: 'POST', body: {} }), onSuccess: refresh })

  const openNew = () => { setCur(null); setF(empty()); setErr(''); setFe({}); setOpen(true) }
  const openRow = (e: Employe) => { if (!chief) return; setCur(e); setF(from(e)); setErr(''); setFe({}); setOpen(true) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const errs: typeof fe = {}
    if (!f.nom.trim()) errs.nom = t('pay.emp.nameRequired')
    if (!(Number(f.base) >= 0) || f.base.trim() === '') errs.base = t('pay.emp.baseInvalid')
    setFe(errs)
    if (Object.keys(errs).length) return
    setNote(''); setWarn('')
    try { const r = await save.mutateAsync(); setOpen(false); if (r?.warnings?.length) setWarn(r.warnings.join(' · ')) } catch (x) { setErr((x as Error).message) }
  }
  async function onImport() {
    setErr(''); setNote('')
    try { const r = await importOps.mutateAsync(); setNote(t('pay.emp.imported', { n: r.crees })) } catch (x) { setErr((x as Error).message) }
  }

  const opOptions = useMemo(() => (ops.data ?? []).map((o) => ({ value: o.id, label: `${o.nom} ${o.prenom ?? ''}`.trim() })), [ops.data])
  const modeOptions = MODES.map((m) => ({ value: m, label: t(`pay.mode.${m}`) }))
  const columns: Col<Employe>[] = [
    { id: 'matricule', header: t('pay.emp.matricule'), accessor: (e) => e.matricule },
    { id: 'nom', header: t('pay.emp.nom'), accessor: (e) => `${e.nom} ${e.prenom ?? ''}`.trim(), cell: (e) => <span className="font-medium">{`${e.nom} ${e.prenom ?? ''}`.trim()}</span> },
    { id: 'poste', header: t('pay.emp.poste'), accessor: (e) => e.poste },
    { id: 'operateur', header: t('pay.emp.operateur'), accessor: (e) => e.operateur_nom?.trim(), hidden: true },
    { id: 'base', header: t('pay.emp.base'), accessor: (e) => e.salaire_base, numeric: true, cell: (e) => (Number(e.salaire_base) ? <span className="num">{$(Number(e.salaire_base))}</span> : <span className="text-danger">{t('pay.emp.noBase')}</span>) },
    { id: 'mode', header: t('pay.mode'), accessor: (e) => e.mode_paiement, cell: (e) => t(`pay.mode.${e.mode_paiement}`, { defaultValue: e.mode_paiement }) },
    { id: 'avances', header: t('pay.emp.advances'), accessor: (e) => e.avances_en_cours, numeric: true, cell: (e) => <span className="num">{$(Number(e.avances_en_cours))}</span> },
    { id: 'actif', header: t('pay.emp.active'), accessor: (e) => (e.actif ? t('pay.emp.active') : t('pay.emp.inactive')) },
  ]
  const actions = chief ? (
    <>
      <button type="button" onClick={onImport} disabled={importOps.isPending} className={`${btn} inline-flex items-center gap-2`}><Users size={16} aria-hidden />{t('pay.emp.import')}</button>
      <button type="button" onClick={openNew} className={`${btnPrimary} inline-flex items-center gap-2`}><Plus size={16} aria-hidden />{t('pay.emp.new')}</button>
    </>
  ) : undefined

  if (error) return <QueryError error={error} onRetry={() => refetch()} />
  return (
    <div>
      {note && <p role="status" className={`${okCls} mb-3`}>{note}</p>}
      {warn && <p role="status" className="mb-3 rounded-md bg-warning-bg px-3 py-2 text-warning">{warn}</p>}
      {err && !open && <p role="alert" className={`${alertCls} mb-3`}>{err}</p>}
      <DataTable id="pay-employes" empty={{ text: t('empty.employees'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.employees')}</button> }} rows={data ?? []} columns={columns} getRowId={(e) => e.id} loading={isLoading} onRowClick={openRow} exportName="employes" actions={actions}
        facets={[{ id: 'actif', label: t('pay.emp.filterActive'), accessor: (e) => (e.actif ? t('pay.emp.active') : t('pay.emp.inactive')) }, { id: 'mode', label: t('pay.emp.filterMode'), accessor: (e) => e.mode_paiement, format: (v) => t(`pay.mode.${v}`, { defaultValue: String(v) }) }]} />
      <Drawer open={open} onOpenChange={setOpen} title={cur ? `${cur.nom} ${cur.prenom ?? ''}`.trim() : t('pay.emp.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className={btn}>{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className={btnPrimary}>{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
            <Field label={t('pay.emp.matricule')} htmlFor="pe-mat"><input id="pe-mat" value={f.matricule} onChange={(e) => set('matricule', e.target.value)} className={inputCls} placeholder={t('pay.emp.matriculeHint')} /></Field>
            <Field label={t('pay.emp.poste')} htmlFor="pe-poste"><input id="pe-poste" value={f.poste} onChange={(e) => set('poste', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.nom')} htmlFor="pe-nom"><input id="pe-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} autoFocus />{fe.nom && <p className="mt-1 text-sm text-danger">{fe.nom}</p>}</Field>
            <Field label={t('pay.emp.prenom')} htmlFor="pe-prenom"><input id="pe-prenom" value={f.prenom} onChange={(e) => set('prenom', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.operateur')} htmlFor="pe-op" className="sm:col-span-2"><SmartSelect id="pe-op" options={opOptions} value={f.operateur} clearable loading={ops.isLoading} onChange={(v) => set('operateur', v === null ? null : Number(v))} /></Field>
            <Field label={t('pay.emp.cin')} htmlFor="pe-cin"><input id="pe-cin" value={f.cin} onChange={(e) => set('cin', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.cnss')} htmlFor="pe-cnss"><input id="pe-cnss" value={f.cnss} onChange={(e) => set('cnss', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.hired')} htmlFor="pe-hired"><DateInput id="pe-hired" value={f.hired} onChange={(e) => set('hired', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.base')} htmlFor="pe-base"><input id="pe-base" inputMode="decimal" value={f.base} onChange={(e) => set('base', e.target.value)} className={inputCls} />{fe.base && <p className="mt-1 text-sm text-danger">{fe.base}</p>}</Field>
            <Field label={t('pay.mode')} htmlFor="pe-mode"><SmartSelect id="pe-mode" options={modeOptions} value={f.mode} onChange={(v) => set('mode', v === null ? 'VIREMENT' : String(v))} /></Field>
            <Field label={t('pay.emp.rib')} htmlFor="pe-rib"><input id="pe-rib" value={f.rib} onChange={(e) => set('rib', e.target.value)} className={inputCls} /></Field>
            <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={f.chef} onChange={(e) => set('chef', e.target.checked)} />{t('pay.emp.chefFamille')}</label>
            <Field label={t('pay.emp.enfants')} htmlFor="pe-enf"><input id="pe-enf" inputMode="numeric" value={f.enfants} onChange={(e) => set('enfants', e.target.value)} className={inputCls} /></Field>
            <p className="text-sm text-muted sm:col-span-2">{t('pay.emp.familyHint')}</p>
            <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={f.actif} onChange={(e) => set('actif', e.target.checked)} />{t('pay.emp.active')}</label>
            {err && <p role="alert" className={`${alertCls} sm:col-span-2`}>{err}</p>}
          </form>
        )}
      </Drawer>
    </div>
  )
}
