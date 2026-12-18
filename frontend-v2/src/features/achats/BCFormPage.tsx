import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye } from 'lucide-react'
import { useT } from '../../i18n'
import { previewPdf } from '../../lib/pdfViewer'
import { Field, inputCls } from '../../components/Field'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { PageHeader } from '../../components/PageHeader'
import { SmartSelect, type Option } from '../../components/smart-select'
import { asTyped, reduceAuto, type AutoRule, type AutoState } from '../../lib/autofill'
import { useFournisseurs, useMateriaux, type Materiau } from '../../lib/queries'
import { useCreateBC, type BCPayload } from './achatsApi'
import { DateInput } from '../../components/DateInput'
import { DraftBanner } from '../../components/DraftBanner'
import { useDraft } from '../../lib/useDraft'

type Line = { materiau_id: number | null; description: string; quantite?: number; unite?: string }
const rules: AutoRule<Line>[] = [{
  source: 'materiau_id', clears: ['description', 'unite'],
  fills: (id, ctx: { materiaux: Materiau[] }) => { const m = ctx.materiaux.find((x) => x.id === id); return m ? { description: m.nom, unite: m.unite ?? undefined } : {} },
}]
const newLine = (): AutoState<Line> => ({ values: { materiau_id: null, description: '', quantite: 1 }, touched: new Set(), auto: new Set() })

export function BCFormPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const fournQ = useFournisseurs()
  const fournisseurs = useMemo(() => fournQ.data ?? [], [fournQ.data])
  const matQ = useMateriaux()
  const materiaux = useMemo(() => matQ.data ?? [], [matQ.data])
  const create = useCreateBC()
  const [supplier, setSupplier] = useState<string | null>(null)
  const [expected, setExpected] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<AutoState<Line>[]>(() => [newLine()])
  const [error, setError] = useState('')
  const draft = useDraft({ supplier, expected, notes, lines: lines.map((l) => l.values) }, { key: 'bc:new', message: t('draft.leaveAsk') })

  const supplierOptions = useMemo<Option[]>(() => fournisseurs.filter((f) => f.statut !== 'INACTIF').map((f) => ({ value: f.nom, label: f.nom, hint: f.code })), [fournisseurs])
  const itemOptions = useMemo<Option[]>(
    () => [...materiaux].sort((a, b) => Number(b.fournisseur === supplier) - Number(a.fournisseur === supplier)).map((m) => ({
      value: m.id, label: m.nom, hint: m.code ?? undefined, keywords: [m.code ?? ''], group: supplier ? (m.fournisseur === supplier ? t('po.thisSupplier') : t('po.otherItems')) : undefined,
    })),
    [materiaux, supplier, t],
  )
  const setL = (i: number, k: keyof Line, v: unknown) => setLines((ls) => ls.map((s, j) => (j === i ? reduceAuto(s, k, v as never, true, rules, { materiaux }) : s)))
  const cols: GridCol<Line>[] = [
    { id: 'materiau_id', header: t('po.material'), kind: 'select', width: 'w-64', value: (l) => l.materiau_id, options: itemOptions, loading: matQ.isLoading, ariaLabel: t('po.material'), placeholder: t('po.materialPlaceholder'), storageKey: 'bc-item' },
    { id: 'description', header: t('po.description'), kind: 'text', value: (l) => l.description, ariaLabel: t('po.description') },
    { id: 'unite', header: t('po.unit'), kind: 'readonly', width: 'w-24', value: (l) => l.unite },
    { id: 'quantite', header: t('po.qty'), kind: 'number', align: 'right', width: 'w-28', value: (l) => l.quantite, ariaLabel: t('po.qty') },
  ]

  function buildBody(): BCPayload | null {
    if (!supplier) { setError(t('po.needSupplier')); return null }
    const valid = lines.map((l) => l.values).filter((l) => l.description.trim() && (l.quantite ?? 0) > 0)
    if (valid.length === 0) { setError(t('po.needLine')); return null }
    return { fournisseur: supplier, da_id: null, date_livraison_prevue: expected || null, notes: notes.trim() || null, lignes: valid.map((l) => ({ materiau_id: l.materiau_id, description: l.description.trim(), quantite: l.quantite as number, unite: l.unite || 'pcs' })) }
  }

  async function save() {
    setError('')
    const body = buildBody()
    if (!body) return
    try { const r = await create.mutateAsync(body); draft.clear(); navigate(`/purchasing/orders/${r.id}`) } catch (e) { setError((e as Error).message) }
  }

  const [previewing, setPreviewing] = useState(false)
  async function preview() {
    setError('')
    const body = buildBody()
    if (!body) return
    setPreviewing(true)
    try { await previewPdf('/api/achats/bc/preview/pdf', { body, title: t('po.previewTitle'), draft: true }) }
    catch (e) { setError((e as Error).message) }
    finally { setPreviewing(false) }
  }

  return (
    <div>
      <PageHeader back={{ to: '/purchasing/orders', label: t('nav.i.purchaseOrders') }} title={t('po.new')} />
      <div className="max-w-6xl space-y-6">
        <DraftBanner draft={draft} onRestore={(s) => { setSupplier(s.supplier); setExpected(s.expected); setNotes(s.notes); setLines(s.lines.map(asTyped)) }} />
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('po.supplier')} htmlFor="po-sup"><SmartSelect id="po-sup" options={supplierOptions} loading={fournQ.isLoading} value={supplier} placeholder={t('po.supplierPlaceholder')} clearable onChange={(v) => setSupplier(v === null ? null : String(v))} /></Field>
            <Field label={t('po.expected')} htmlFor="po-exp"><DateInput id="po-exp" value={expected} onChange={(e) => setExpected(e.target.value)} className={inputCls} /></Field>
          </div>
        </section>
        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-3 text-base font-semibold">{t('po.lines')}</h2>
          <LineGrid rows={lines.map((l) => l.values)} columns={cols} isAuto={(i, c) => lines[i]?.auto.has(c as keyof Line) ?? false} addLabel={t('po.addLine')} removeLabel={t('po.removeLine')}
            onAdd={() => setLines((ls) => [...ls, newLine()])} onRemove={(i) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))}
            onCell={(i, c, v) => setL(i, c as keyof Line, c === 'materiau_id' ? (v == null ? null : Number(v)) : v)} />
          <p className="mt-3 text-sm text-muted">{t('po.priceHint')}</p>
        </section>
        <section className="rounded-xl border border-line bg-surface p-5"><Field label={t('po.notes')} htmlFor="po-notes"><textarea id="po-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field></section>
        {error && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{error}</p>}
      </div>
      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex justify-end gap-3 border-t border-line bg-surface px-6 py-3">
        <button type="button" onClick={preview} disabled={previewing} aria-label={previewing ? t('common.loading') : t('pdf.preview')} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-60 sm:px-4"><Eye size={16} aria-hidden /><span className="hidden sm:inline">{previewing ? t('common.loading') : t('pdf.preview')}</span></button>
        <button type="button" onClick={save} disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('po.save')}</button>
      </div>
    </div>
  )
}
