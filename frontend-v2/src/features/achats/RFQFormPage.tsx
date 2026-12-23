import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { Field, inputCls } from '../../components/Field'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { PageHeader } from '../../components/PageHeader'
import { type Option } from '../../components/smart-select'
import { norm } from '../../components/smart-select/filterOptions'
import { asTyped, reduceAuto, type AutoRule, type AutoState } from '../../lib/autofill'
import { useFournisseurs, useMateriaux, type Materiau } from '../../lib/queries'
import { useCreateDP, type DPCreateBody } from './achatsApi'
import { DateInput } from '../../components/DateInput'
import { DraftBanner } from '../../components/DraftBanner'
import { useDraft } from '../../lib/useDraft'

type Line = { /** Purchase request this line answers: marked ordered with it. */ da_id?: number; materiau_id: number | null; description: string; quantite?: number; unite?: string }
const rules: AutoRule<Line>[] = [{
  source: 'materiau_id', clears: ['description', 'unite'],
  fills: (id, ctx: { materiaux: Materiau[] }) => { const m = ctx.materiaux.find((x) => x.id === id); return m ? { description: m.nom, unite: m.unite ?? undefined } : {} },
}]
/** A purchase request handed over by "Ask for prices": it becomes the first line. */
type FromDA = { da_id?: number; materiau_id: number | null; description: string; quantite: number; unite: string; objet: string }
const newLine = (): AutoState<Line> => ({ values: { materiau_id: null, description: '', quantite: 1 }, touched: new Set(), auto: new Set() })

export function RFQFormPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const fournQ = useFournisseurs()
  const matQ = useMateriaux()
  const create = useCreateDP()
  const fournisseurs = useMemo(() => (fournQ.data ?? []).filter((f) => f.statut !== 'INACTIF'), [fournQ.data])
  const materiaux = useMemo(() => matQ.data ?? [], [matQ.data])
  const state = useLocation().state as { fromDA?: FromDA; fromDAs?: FromDA[] } | null
  const fromDA = state?.fromDA ?? state?.fromDAs?.[0]
  const requested = state?.fromDAs ?? (state?.fromDA ? [state.fromDA] : [])
  const [objet, setObjet] = useState(fromDA?.objet ?? '')
  const [limite, setLimite] = useState('')
  const [notes, setNotes] = useState('')
  const [picked, setPicked] = useState<number[]>([])
  const [filter, setFilter] = useState('')
  // Requests handed over: tick the suppliers already linked to their items, once the lists are there.
  const [linked, setLinked] = useState(false)
  if (!linked && requested.length && materiaux.length && fournisseurs.length) {
    setLinked(true)
    const names = new Set(requested.map((r) => materiaux.find((m) => m.id === r.materiau_id)?.fournisseur))
    const ids = fournisseurs.filter((f) => names.has(f.nom)).map((f) => f.id)
    if (ids.length) setPicked((s) => [...new Set([...s, ...ids])])
  }
  const [lines, setLines] = useState<AutoState<Line>[]>(() => requested.length
    ? requested.map((r) => ({ values: { da_id: r.da_id, materiau_id: r.materiau_id, description: r.description, quantite: r.quantite, unite: r.unite }, touched: new Set<keyof Line>(['materiau_id', 'description', 'quantite', 'unite']), auto: new Set<keyof Line>() }))
    : [newLine()])
  const [error, setError] = useState('')
  const draft = useDraft({ objet, limite, notes, picked, lines: lines.map((l) => l.values) }, { key: 'rfq:new', enabled: !fromDA, message: t('draft.leaveAsk') })

  const shown = useMemo(() => fournisseurs.filter((f) => !filter || norm(`${f.nom} ${f.ville ?? ''} ${f.code ?? ''}`).includes(norm(filter))), [fournisseurs, filter])
  const itemOptions = useMemo<Option[]>(() => materiaux.map((m) => ({ value: m.id, label: m.nom, hint: m.code ?? undefined, keywords: [m.code ?? ''] })), [materiaux])
  const toggle = (id: number) => setPicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  const setL = (i: number, k: keyof Line, v: unknown) => {
    setLines((ls) => ls.map((s, j) => (j === i ? reduceAuto(s, k, v as never, true, rules, { materiaux }) : s)))
    if (k === 'materiau_id') {
      // Ask the supplier already linked to the chosen item.
      const m = materiaux.find((x) => x.id === v)
      const f = m?.fournisseur ? fournisseurs.find((x) => x.nom === m.fournisseur) : undefined
      if (f) setPicked((s) => (s.includes(f.id) ? s : [...s, f.id]))
    }
  }
  const cols: GridCol<Line>[] = [
    { id: 'materiau_id', header: t('rfq.item'), kind: 'select', width: 'w-64', value: (l) => l.materiau_id, options: itemOptions, loading: matQ.isLoading, ariaLabel: t('rfq.item'), placeholder: t('rfq.itemPlaceholder'), storageKey: 'rfq-item' },
    { id: 'description', header: t('rfq.description'), kind: 'text', value: (l) => l.description, ariaLabel: t('rfq.description') },
    { id: 'unite', header: t('rfq.unit'), kind: 'readonly', width: 'w-24', value: (l) => l.unite },
    { id: 'quantite', header: t('rfq.qty'), kind: 'number', align: 'right', width: 'w-28', value: (l) => l.quantite, ariaLabel: t('rfq.qty') },
  ]

  async function save() {
    setError('')
    if (picked.length === 0) return setError(t('rfq.needSuppliers'))
    const valid = lines.map((l) => l.values).filter((l) => l.description.trim() && (l.quantite ?? 0) > 0)
    if (valid.length === 0) return setError(t('rfq.needLine'))
    const body: DPCreateBody = {
      ...(objet.trim() ? { objet: objet.trim() } : {}), ...(limite ? { date_limite: limite } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}),
      fournisseur_ids: [...picked].sort((a, b) => a - b),
      lignes: valid.map((l) => ({ ...(l.da_id ? { da_id: l.da_id } : {}), materiau_id: l.materiau_id, description: l.description.trim(), quantite: l.quantite as number, unite: l.unite || 'pcs' })),
    }
    try { const r = await create.mutateAsync(body); draft.clear(); navigate(`/purchasing/rfq/${r.id}`) } catch (e) { setError((e as Error).message) }
  }

  return (
    <div>
      <PageHeader back={{ to: '/purchasing/rfq', label: t('nav.i.rfq') }} title={t('rfq.new')} />
      <div className="max-w-6xl space-y-6">
        <DraftBanner draft={draft} onRestore={(s) => { setObjet(s.objet); setLimite(s.limite); setNotes(s.notes); setPicked(s.picked); setLines(s.lines.map(asTyped)) }} />
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('rfq.object')} htmlFor="rfq-obj"><input id="rfq-obj" value={objet} onChange={(e) => setObjet(e.target.value)} className={inputCls} /></Field>
            <Field label={t('rfq.deadline')} htmlFor="rfq-lim"><DateInput id="rfq-lim" value={limite} onChange={(e) => setLimite(e.target.value)} className={inputCls} /></Field>
          </div>
        </section>
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">{t('rfq.pickSuppliers')}</h2>
            <input placeholder={t('rfq.searchSuppliers')} aria-label={t('rfq.searchSuppliers')} value={filter} onChange={(e) => setFilter(e.target.value)} className={`${inputCls} max-w-xs`} />
          </div>
          {fournQ.isLoading && <p className="text-muted">{t('common.loading')}</p>}
          <ul className="grid max-h-56 gap-1 overflow-auto sm:grid-cols-2">
            {shown.map((f) => (
              <li key={f.id}><label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-surface-2"><input type="checkbox" checked={picked.includes(f.id)} onChange={() => toggle(f.id)} /><span>{f.nom}</span>{f.ville && <span className="text-sm text-muted">{f.ville}</span>}</label></li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted">{t('rfq.suppliersPicked', { n: picked.length })}</p>
        </section>
        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-3 text-base font-semibold">{t('rfq.lines')}</h2>
          <LineGrid rows={lines.map((l) => l.values)} columns={cols} isAuto={(i, c) => lines[i]?.auto.has(c as keyof Line) ?? false} addLabel={t('rfq.addLine')} removeLabel={t('rfq.removeLine')}
            onAdd={() => setLines((ls) => [...ls, newLine()])} onRemove={(i) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))}
            onCell={(i, c, v) => setL(i, c as keyof Line, c === 'materiau_id' ? (v == null ? null : Number(v)) : v)} />
        </section>
        <section className="rounded-xl border border-line bg-surface p-5"><Field label={t('rfq.notes')} htmlFor="rfq-notes"><textarea id="rfq-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field></section>
        {error && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{error}</p>}
      </div>
      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex justify-end border-t border-line bg-surface px-6 py-3">
        <button type="button" onClick={save} disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('rfq.save')}</button>
      </div>
    </div>
  )
}
