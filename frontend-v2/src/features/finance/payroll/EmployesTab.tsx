import { PageHeader } from '../../../components/PageHeader'
import { Flash } from '../../../components/Flash'
import { fmtDate } from '../../../lib/format'
import { addDays, isoToday } from '../../../lib/dates'
import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2, Users } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { api } from '../../../lib/api'
import { money } from '../../../lib/format'
import { MODES, SITUATIONS, TYPES_CONTRAT, TYPES_PIECE, bankOfRib, isChief, useBanques, useEmployes, type Employe, type Enfant } from './api'
import { alertCls, btn, btnPrimary } from './Panels'
import { DateInput } from '../../../components/DateInput'
import { DepartDialog } from './DepartDialog'
import { Link, useSearchParams } from 'react-router-dom'

type Op = { id: number; nom: string; prenom?: string | null }
const REGIMES = ['48', '40', 'PARTIEL'] as const
/** P1.1 text fields of the employee record, sent as typed (empty = cleared on an update). */
const EXTRA = ['nationalite', 'lieu_naissance', 'adresse', 'ville', 'code_postal', 'categorie', 'echelon', 'qualification', 'convention_collective',
  'centre_cout', 'departement', 'sexe', 'situation_familiale', 'type_contrat', 'motif_sortie'] as const
const DATES = ['date_naissance', 'date_sortie', 'date_fin_contrat'] as const
type Extra = Record<(typeof EXTRA)[number] | (typeof DATES)[number], string>
const MOTIFS_SORTIE = ['DEMISSION', 'LICENCIEMENT_ECO', 'LICENCIEMENT_FAUTE_GRAVE', 'LICENCIEMENT_AUTRE', 'FIN_CDD', 'FIN_ESSAI', 'RETRAITE', 'DECES', 'RUPTURE_AMIABLE'] as const
type F = { matricule: string; nom: string; prenom: string; poste: string; operateur: number | null; piece: string; numero: string; cnss: string; hired: string; base: string; mode: string; rib: string; actif: boolean; chef: boolean; enfants: string; parents: string; kids: Enfant[]; kidsTouched: boolean; banqueId: number | null; banqueTexte: string; regime: string; tp: string } & Extra
const FORM = 'pay-emp-form'
const blankExtra = (): Extra => Object.fromEntries([...EXTRA, ...DATES].map((k) => [k, ''])) as Extra
const empty = (): F => ({ matricule: '', nom: '', prenom: '', poste: '', operateur: null, piece: 'CIN', numero: '', cnss: '', hired: '', base: '0', mode: 'VIREMENT', rib: '', actif: true, chef: false, enfants: '0', parents: '0', kids: [], kidsTouched: false, banqueId: null, banqueTexte: '', regime: '', tp: '100', ...blankExtra() })
const from = (e: Employe): F => ({
  matricule: e.matricule, nom: e.nom, prenom: e.prenom ?? '', poste: e.poste ?? '', operateur: e.operateur_id ?? null, piece: e.type_piece ?? 'CIN',
  numero: e.numero_piece ?? e.cin ?? '', cnss: e.cnss ?? '', hired: (e.date_embauche ?? '').slice(0, 10), base: String(e.salaire_base ?? 0), mode: e.mode_paiement,
  rib: e.rib ?? '', actif: e.actif, chef: !!e.chef_famille, enfants: String(e.nb_enfants ?? 0), parents: String(e.parents_a_charge ?? 0),
  kids: (e.enfants ?? []).map((k) => ({ ...k, date_naissance: (k.date_naissance ?? '').slice(0, 10), date_fin_charge: (k.date_fin_charge ?? '').slice(0, 10) })), kidsTouched: false,
  banqueId: e.banque_id ?? null, banqueTexte: e.banque ?? '', regime: e.regime_horaire ?? '', tp: String(e.taux_temps_partiel ?? 100),
  ...(Object.fromEntries([...EXTRA, ...DATES].map((k) => [k, String((e as Record<string, unknown>)[k] ?? '').slice(0, DATES.includes(k as (typeof DATES)[number]) ? 10 : undefined)])) as Extra),
})

export function EmployesTab({ title }: { title?: string } = {}) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const chief = isChief()
  const { data, isLoading, error, refetch } = useEmployes()
  const ops = useQuery({ queryKey: ['operateurs'], queryFn: () => api<Op[]>('/api/operateurs'), enabled: chief })
  const banks = useBanques()
  const bankList = useMemo(() => banks.data?.banques ?? [], [banks.data])
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<Employe | null>(null)
  const [f, setF] = useState<F>(empty())
  const [err, setErr] = useState('')
  const [fe, setFe] = useState<{ nom?: string; base?: string; numero?: string; kids?: string }>({})
  const [note, setNote] = useState('')
  const [warn, setWarn] = useState('')
  const [leaving, setLeaving] = useState<Employe | null>(null)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const setKid = (i: number, patch: Partial<Enfant>) => setF((s) => ({ ...s, kidsTouched: true, kids: s.kids.map((k, j) => (j === i ? { ...k, ...patch } : k)) }))
  const opts = (prefix: string, values: readonly string[]) => values.map((v) => ({ value: v, label: t(`${prefix}.${v}`) }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['paie'] })
  const $ = (n: number) => money(n, 'TND', i18n.language)

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { nom: f.nom.trim(), salaire_base: Number(f.base), mode_paiement: f.mode, actif: f.actif, chef_famille: f.chef, nb_enfants: Math.max(0, Math.trunc(Number(f.enfants) || 0)) }
      const opt: [string, string][] = [['matricule', f.matricule.trim()], ['prenom', f.prenom.trim()], ['poste', f.poste.trim()], ['cnss', f.cnss.trim()], ['date_embauche', f.hired], ['rib', f.rib.trim()]]
      for (const [k, v] of opt) if (v) body[k] = v
      // identity document (P1.1): CIN 8 digits, passport / residence card 5-20 characters
      if (f.numero.trim() || (cur && (cur.numero_piece ?? cur.cin))) { body.type_piece = f.piece; body.numero_piece = f.numero.trim() || null }
      // on an update every P1.1 field is sent (empty = cleared); on a creation only the ones filled in
      for (const k of [...EXTRA, ...DATES]) { const v = f[k].trim(); if (v || cur) body[k] = v || null }
      if (Number(f.parents) || cur) body.parents_a_charge = Math.max(0, Math.trunc(Number(f.parents) || 0))
      if (f.kidsTouched || f.kids.length) {
        body.enfants = f.kids.map((k) => ({ prenom: k.prenom.trim(), date_naissance: k.date_naissance || null, etudiant_non_boursier: !!k.etudiant_non_boursier, handicape: !!k.handicape, a_charge: k.a_charge !== false, date_fin_charge: k.date_fin_charge || null }))
        delete body.nb_enfants
      }
      if (f.operateur !== null) body.operateur_id = f.operateur
      if (f.banqueId !== null || cur) body.banque_id = f.banqueId
      if (f.regime || cur) body.regime_horaire = f.regime || null
      if (f.regime === 'PARTIEL') body.taux_temps_partiel = Number(f.tp.replace(',', '.')) || 100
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
    if (f.piece === 'CIN' && f.numero.trim() && !/^\d{8}$/.test(f.numero.replace(/\s/g, ''))) errs.numero = t('pay.emp.cinInvalid')
    if (f.kids.some((k) => !k.prenom.trim())) errs.kids = t('pay.emp.kidNameRequired')
    setFe(errs)
    // Show where it went wrong: the form is long, the field may be off screen.
    const first = errs.nom ? 'pe-nom' : errs.numero ? 'pe-cin' : errs.base ? 'pe-base' : errs.kids ? `pe-k${f.kids.findIndex((k) => !k.prenom.trim())}-p` : null
    if (first) return document.getElementById(first)?.focus()
    setNote(''); setWarn('')
    try { const r = await save.mutateAsync(); setOpen(false); if (r?.warnings?.length) setWarn(r.warnings.join(' · ')) } catch (x) { setErr((x as Error).message) }
  }
  // ?operateur=<id> (from the Operators page): a new record for that person, name already filled in.
  const [params, setParams] = useSearchParams()
  const wanted = params.get('operateur')
  const [handled, setHandled] = useState<string | null>(null)
  const op = wanted && chief && data ? ops.data?.find((o) => String(o.id) === wanted) : undefined
  if (op && handled !== wanted) {   // adjusted while rendering: once per link, as soon as both lists are in
    const known = data!.find((e) => e.operateur_id === op.id)
    setHandled(wanted)
    setCur(known ?? null)
    setF(known ? from(known) : { ...empty(), nom: op.nom, prenom: op.prenom ?? '', operateur: op.id })
    setErr(''); setFe({}); setOpen(true)
  }
  // Once opened, the address is cleaned so that going back or reloading does not open it again.
  useEffect(() => {
    if (handled) setParams((p) => { p.delete('operateur'); return p }, { replace: true })
  }, [handled, setParams])
  async function onImport() {
    setErr(''); setNote('')
    try { const r = await importOps.mutateAsync(); setNote(t('pay.emp.imported', { n: r.crees })) } catch (x) { setErr((x as Error).message) }
  }

  const ribBank = bankOfRib(f.rib, bankList)
  const ribMismatch = !!(ribBank && f.banqueId !== null && ribBank.id !== f.banqueId)
  const onRib = (v: string) => setF((s) => {
    const b = bankOfRib(v, bankList)
    return { ...s, rib: v, banqueId: s.banqueId === null && b ? b.id : s.banqueId }
  })
  const bankOptions = useMemo(() => bankList.filter((b) => b.actif || b.id === f.banqueId).map((b) => ({ value: b.id, label: `${b.code_rib ? `${b.code_rib} · ` : ''}${b.nom}${b.a_confirmer ? ` (${t('pay.bank.toConfirm')})` : ''}` })), [bankList, f.banqueId, t])
  const regimeOptions = [{ value: 'DEFAUT', label: t('pay.regime.defaut') }, ...REGIMES.map((r) => ({ value: r, label: t(`pay.regime.${r}`) }))]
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
    { id: 'fin', header: t('pay.emp.finContrat'), accessor: (e) => (e.type_contrat === 'CDD' ? (e.date_fin_contrat ?? '').slice(0, 10) : ''), cell: (e) => {
      const end = e.type_contrat === 'CDD' && e.actif ? (e.date_fin_contrat ?? '').slice(0, 10) : ''
      if (!end) return '—'
      // Flagged 30 days ahead: time to renew or prepare the exit.
      return <span className={end <= addDays(isoToday(), 30) ? 'font-semibold text-danger' : ''}>{fmtDate(end)}</span>
    } },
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
      {title && <PageHeader title={title} actions={actions} />}
      <Flash text={note} className="mb-3" />
      {warn && <p role="status" className="mb-3 rounded-md bg-warning-bg px-3 py-2 text-warning">{warn}</p>}
      {err && !open && <p role="alert" className={`${alertCls} mb-3`}>{err}</p>}
      <DataTable id="pay-employes" empty={{ text: t('empty.employees'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.employees')}</button> }} rows={data ?? []} columns={columns} getRowId={(e) => e.id} loading={isLoading} onRowClick={openRow} exportName="employes" actions={title ? undefined : actions}
        facets={[{ id: 'actif', label: t('pay.emp.filterActive'), accessor: (e) => (e.actif ? t('pay.emp.active') : t('pay.emp.inactive')) }, { id: 'mode', label: t('pay.emp.filterMode'), accessor: (e) => e.mode_paiement, format: (v) => t(`pay.mode.${v}`, { defaultValue: String(v) }) }]} />
      <Drawer open={open} onOpenChange={setOpen} title={cur ? `${cur.nom} ${cur.prenom ?? ''}`.trim() : t('pay.emp.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className={btn}>{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className={btnPrimary}>{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
            {cur && (
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                {/* Someone who left still needs a work certificate. */}
                {(cur.actif ? (['avances', 'attestations'] as const) : (['attestations'] as const)).map((tab) => <Link key={tab} to={`/finance/payroll?tab=${tab}&employe=${cur.id}`} className={btn}>{t(`pay.emp.act.${tab}`)}</Link>)}
                {cur.actif && <button type="button" className={btn} onClick={() => setLeaving(cur)}>{t('pay.dep.open')}</button>}
              </div>
            )}
            <Field label={t('pay.emp.matricule')} htmlFor="pe-mat"><input id="pe-mat" value={f.matricule} onChange={(e) => set('matricule', e.target.value)} className={inputCls} placeholder={t('pay.emp.matriculeHint')} /></Field>
            <Field label={t('pay.emp.poste')} htmlFor="pe-poste"><input id="pe-poste" value={f.poste} onChange={(e) => set('poste', e.target.value)} className={inputCls} /></Field>
            <Field required label={t('pay.emp.nom')} htmlFor="pe-nom"><input id="pe-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} autoFocus />{fe.nom && <p className="mt-1 text-sm text-danger">{fe.nom}</p>}</Field>
            <Field label={t('pay.emp.prenom')} htmlFor="pe-prenom"><input id="pe-prenom" value={f.prenom} onChange={(e) => set('prenom', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.operateur')} htmlFor="pe-op" className="sm:col-span-2"><SmartSelect id="pe-op" options={opOptions} value={f.operateur} clearable loading={ops.isLoading} onChange={(v) => set('operateur', v === null ? null : Number(v))} /></Field>
            <h3 className="font-semibold sm:col-span-2">{t('pay.emp.sec.identity')}</h3>
            <Field label={t('pay.emp.piece')} htmlFor="pe-piece"><SmartSelect id="pe-piece" options={opts('pay.piece', TYPES_PIECE)} value={f.piece} onChange={(v) => set('piece', v === null ? 'CIN' : String(v))} /></Field>
            <Field label={t('pay.emp.numeroPiece')} htmlFor="pe-cin"><input id="pe-cin" value={f.numero} onChange={(e) => set('numero', e.target.value)} className={inputCls} />{fe.numero && <p className="mt-1 text-sm text-danger">{fe.numero}</p>}</Field>
            <Field label={t('pay.emp.nationalite')} htmlFor="pe-nat"><input id="pe-nat" value={f.nationalite} onChange={(e) => set('nationalite', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.sexe')} htmlFor="pe-sexe"><SmartSelect id="pe-sexe" options={opts('pay.sexe', ['M', 'F'])} value={f.sexe || null} clearable onChange={(v) => set('sexe', v === null ? '' : String(v))} /></Field>
            <Field label={t('pay.emp.naissance')} htmlFor="pe-dn"><DateInput id="pe-dn" value={f.date_naissance} onChange={(e) => set('date_naissance', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.lieuNaissance')} htmlFor="pe-ln"><input id="pe-ln" value={f.lieu_naissance} onChange={(e) => set('lieu_naissance', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.adresse')} htmlFor="pe-adr" className="sm:col-span-2"><input id="pe-adr" value={f.adresse} onChange={(e) => set('adresse', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.ville')} htmlFor="pe-ville"><input id="pe-ville" value={f.ville} onChange={(e) => set('ville', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.cp')} htmlFor="pe-cp"><input id="pe-cp" value={f.code_postal} onChange={(e) => set('code_postal', e.target.value)} className={inputCls} /></Field>
            <h3 className="font-semibold sm:col-span-2">{t('pay.emp.sec.job')}</h3>
            <Field label={t('pay.emp.cnss')} htmlFor="pe-cnss"><input id="pe-cnss" value={f.cnss} onChange={(e) => set('cnss', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.hired')} htmlFor="pe-hired"><DateInput id="pe-hired" value={f.hired} onChange={(e) => set('hired', e.target.value)} className={inputCls} /></Field>
            <Field required label={t('pay.emp.base')} htmlFor="pe-base"><input id="pe-base" inputMode="decimal" value={f.base} onChange={(e) => set('base', e.target.value)} className={inputCls} />{fe.base && <p className="mt-1 text-sm text-danger">{fe.base}</p>}</Field>
            <Field label={t('pay.mode')} htmlFor="pe-mode"><SmartSelect id="pe-mode" options={modeOptions} value={f.mode} onChange={(v) => set('mode', v === null ? 'VIREMENT' : String(v))} /></Field>
            <Field label={t('pay.emp.categorie')} htmlFor="pe-cat"><input id="pe-cat" value={f.categorie} onChange={(e) => set('categorie', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.echelon')} htmlFor="pe-ech"><input id="pe-ech" value={f.echelon} onChange={(e) => set('echelon', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.qualification')} htmlFor="pe-qual"><input id="pe-qual" value={f.qualification} onChange={(e) => set('qualification', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.convention')} htmlFor="pe-conv"><input id="pe-conv" value={f.convention_collective} onChange={(e) => set('convention_collective', e.target.value)} className={inputCls} placeholder={t('pay.emp.conventionHint')} /></Field>
            <Field label={t('pay.emp.contrat')} htmlFor="pe-contrat"><SmartSelect id="pe-contrat" options={opts('pay.contrat', TYPES_CONTRAT)} value={f.type_contrat || null} clearable onChange={(v) => set('type_contrat', v === null ? '' : String(v))} /></Field>
            {f.type_contrat === 'CDD' && <Field label={t('pay.emp.finContrat')} htmlFor="pe-fin"><DateInput id="pe-fin" value={f.date_fin_contrat} onChange={(e) => set('date_fin_contrat', e.target.value)} className={inputCls} /></Field>}
            <Field label={t('pay.emp.centre')} htmlFor="pe-centre"><input id="pe-centre" value={f.centre_cout} onChange={(e) => set('centre_cout', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.departement')} htmlFor="pe-dep"><input id="pe-dep" value={f.departement} onChange={(e) => set('departement', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.regime')} htmlFor="pe-regime"><SmartSelect id="pe-regime" options={regimeOptions} value={f.regime || 'DEFAUT'} onChange={(v) => set('regime', v === null || v === 'DEFAUT' ? '' : String(v))} /><p className="mt-1 text-xs text-muted">{t('pay.emp.regimeHint')}</p></Field>
            {f.regime === 'PARTIEL' ? <Field label={t('pay.emp.tauxPartiel')} htmlFor="pe-tp"><input id="pe-tp" inputMode="decimal" value={f.tp} onChange={(e) => set('tp', e.target.value)} className={inputCls} /></Field> : <span className="hidden sm:block" />}
            <Field label={t('pay.emp.banque')} htmlFor="pe-banque"><SmartSelect id="pe-banque" options={bankOptions} value={f.banqueId} clearable loading={banks.isLoading} onChange={(v) => set('banqueId', v === null ? null : Number(v))} />
              {f.banqueId === null && f.banqueTexte && <p className="mt-1 text-xs text-muted">{t('pay.bank.legacy', { name: f.banqueTexte })}</p>}</Field>
            <Field label={t('pay.emp.rib')} htmlFor="pe-rib"><input id="pe-rib" value={f.rib} onChange={(e) => onRib(e.target.value)} className={inputCls} inputMode="numeric" />
              {ribMismatch && ribBank && <p role="status" className="mt-1 text-sm text-warning">{t('pay.bank.ribMismatch', { code: ribBank.code_rib ?? '', name: ribBank.nom })}</p>}</Field>
            <h3 className="font-semibold sm:col-span-2">{t('pay.emp.sec.family')}</h3>
            <Field label={t('pay.emp.situation')} htmlFor="pe-sit"><SmartSelect id="pe-sit" options={opts('pay.situation', SITUATIONS)} value={f.situation_familiale || null} clearable onChange={(v) => set('situation_familiale', v === null ? '' : String(v))} /></Field>
            <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={f.chef} onChange={(e) => set('chef', e.target.checked)} />{t('pay.emp.chefFamille')}</label>
            <Field label={t('pay.emp.parents')} htmlFor="pe-par"><input id="pe-par" inputMode="numeric" value={f.parents} onChange={(e) => set('parents', e.target.value)} className={inputCls} /></Field>
            {f.kids.length === 0 && <Field label={t('pay.emp.enfants')} htmlFor="pe-enf"><input id="pe-enf" inputMode="numeric" value={f.enfants} onChange={(e) => set('enfants', e.target.value)} className={inputCls} /></Field>}
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm text-muted">{t('pay.emp.kidsHint')}</p>
              {f.kids.map((k, i) => (
                <fieldset key={i} className="grid gap-2 rounded-md border border-line p-2 sm:grid-cols-3">
                  <legend className="px-1 text-sm">{t('pay.emp.kid', { n: i + 1 })}</legend>
                  <Field label={t('pay.emp.kidPrenom')} htmlFor={`pe-k${i}-p`}><input id={`pe-k${i}-p`} value={k.prenom} onChange={(e) => setKid(i, { prenom: e.target.value })} className={inputCls} /></Field>
                  <Field label={t('pay.emp.naissance')} htmlFor={`pe-k${i}-n`}><DateInput id={`pe-k${i}-n`} value={k.date_naissance ?? ''} onChange={(e) => setKid(i, { date_naissance: e.target.value })} className={inputCls} /></Field>
                  <Field label={t('pay.emp.kidFin')} htmlFor={`pe-k${i}-f`}><DateInput id={`pe-k${i}-f`} value={k.date_fin_charge ?? ''} onChange={(e) => setKid(i, { date_fin_charge: e.target.value })} className={inputCls} /></Field>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={k.a_charge !== false} onChange={(e) => setKid(i, { a_charge: e.target.checked })} />{t('pay.emp.kidCharge')}</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={!!k.etudiant_non_boursier} onChange={(e) => setKid(i, { etudiant_non_boursier: e.target.checked })} />{t('pay.emp.kidEtudiant')}</label>
                  <span className="flex items-center justify-between gap-2"><label className="flex items-center gap-2"><input type="checkbox" checked={!!k.handicape} onChange={(e) => setKid(i, { handicape: e.target.checked })} />{t('pay.emp.kidHandicape')}</label>
                    <button type="button" aria-label={t('pay.emp.kidRemove', { n: i + 1 })} onClick={() => setF((s) => ({ ...s, kidsTouched: true, kids: s.kids.filter((_, j) => j !== i) }))} className="rounded p-1.5 text-danger hover:bg-danger-bg"><Trash2 size={14} aria-hidden /></button></span>
                </fieldset>
              ))}
              {fe.kids && <p className="text-sm text-danger">{fe.kids}</p>}
              <button type="button" onClick={() => setF((s) => ({ ...s, kidsTouched: true, kids: [...s.kids, { prenom: '', a_charge: true }] }))} className={`${btn} inline-flex items-center gap-2`}><Plus size={14} aria-hidden />{t('pay.emp.kidAdd')}</button>
            </div>
            <p className="text-sm text-muted sm:col-span-2">{t('pay.emp.familyHint')}</p>
            <h3 className="font-semibold sm:col-span-2">{t('pay.emp.sec.exit')}</h3>
            <Field label={t('pay.emp.sortie')} htmlFor="pe-sortie"><DateInput id="pe-sortie" value={f.date_sortie} onChange={(e) => set('date_sortie', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pay.emp.motifSortie')} htmlFor="pe-motif"><SmartSelect id="pe-motif" options={opts('pay.motif', MOTIFS_SORTIE)} value={f.motif_sortie || null} clearable onChange={(v) => set('motif_sortie', v === null ? '' : String(v))} /></Field>
            <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={f.actif} onChange={(e) => set('actif', e.target.checked)} />{t('pay.emp.active')}</label>
            {err && <p role="alert" className={`${alertCls} sm:col-span-2`}>{err}</p>}
          </form>
        )}
      </Drawer>
      {leaving && <DepartDialog key={leaving.id} emp={leaving} motifs={opts('pay.motif', MOTIFS_SORTIE)} onClose={() => setLeaving(null)}
        onDone={(text, todo) => { setLeaving(null); setOpen(false); setNote(text); setWarn(todo); void refresh(); void qc.invalidateQueries({ queryKey: ['operateurs'] }) }} />}
    </div>
  )
}
