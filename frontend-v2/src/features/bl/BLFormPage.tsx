import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Eye } from 'lucide-react'
import { useT } from '../../i18n'
import { previewPdf } from '../../lib/pdfViewer'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { PageHeader } from '../../components/PageHeader'
import { SmartSelect, type Option } from '../../components/smart-select'
import { asTyped, reduceAuto, type AutoState } from '../../lib/autofill'
import { isoToday } from '../../lib/dates'
import { money } from '../../lib/format'
import { useClients, useProduits } from '../../lib/queries'
import { NewProductDialog } from '../../components/NewProductDialog'
import { ProductStock } from '../../components/ProductStock'
import { useCommandes } from '../commandes/commandesApi'
import { useBL, useCreateBLStock, useUpdateBLLignes, type BLStockPayload } from './blApi'
import { headRules, lineRules, type Head, type Line } from './blRules'
import { DateInput } from '../../components/DateInput'
import { DraftBanner } from '../../components/DraftBanner'
import { useDraft } from '../../lib/useDraft'
import { api, getSession } from '../../lib/api'

const newLine = (): AutoState<Line> => ({ values: { produit_id: null, designation: '', quantite: 1, remise_pct: 0 }, touched: new Set(), auto: new Set() })
const lineHt = (l: Line) => (l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0) * (1 - (l.remise_pct ?? 0) / 100)

export function BLFormPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const clientsQ = useClients()
  const clients = useMemo(() => clientsQ.data ?? [], [clientsQ.data])
  const produitsQ = useProduits()
  const produits = useMemo(() => produitsQ.data ?? [], [produitsQ.data])
  const { data: commandes = [] } = useCommandes()
  const create = useCreateBLStock()
  const { id: routeId } = useParams()
  const editId = routeId ? Number(routeId) : null
  const detail = useBL(editId ?? NaN)
  const update = useUpdateBLLignes(editId ?? 0)
  const hydrated = useRef(false)
  const [loaded, setLoaded] = useState(false)
  const [head, setHead] = useState<AutoState<Head>>({ values: { client_id: null, commande_id: null, date_livraison: isoToday(), destinataire: '', adresse: '', notes: '' }, touched: new Set(), auto: new Set() })
  const [lines, setLines] = useState<AutoState<Line>[]>(() => [newLine()])
  const [error, setError] = useState('')
  const needCustomer = () => { setError(t('delivery.needCustomer')); document.getElementById('bl-client')?.focus() }
  const h = head.values
  // "New delivery note" from a customer page: choose that customer once the list is there, with its address.
  const [params] = useSearchParams()
  const preset = editId ? null : Number(params.get('client')) || null
  const [presetDone, setPresetDone] = useState(false)
  if (preset && !presetDone && clients.some((c) => c.id === preset)) {
    setPresetDone(true)
    setHead((s) => reduceAuto(s, 'client_id', preset, true, headRules, { clients }))
  }
  const draft = useDraft({ head: head.values, lines: lines.map((l) => l.values) }, { key: 'bl:new', store: !editId, ready: !editId || loaded, message: t('draft.leaveAsk') })

  useEffect(() => {
    const d = detail.data
    if (!editId || !d || hydrated.current || d.statut !== 'DRAFT') return
    hydrated.current = true
    setLoaded(true)
    setHead({ values: { client_id: d.client_id ?? null, commande_id: null, date_livraison: d.date_livraison ?? isoToday(), destinataire: d.destinataire ?? '', adresse: d.adresse ?? '', notes: '' }, touched: new Set(), auto: new Set() })
    // Existing lines keep their server-computed price: mark it as "typed" so it is sent back unchanged.
    setLines(d.lignes.map((l) => ({
      values: { produit_id: l.produit_id ?? null, designation: l.designation, unite: l.unite ?? undefined, quantite: Number(l.quantite), prix_unitaire_ht: l.prix_unitaire_ht == null ? undefined : Number(l.prix_unitaire_ht), remise_pct: Number(l.remise_pct ?? 0), service: l.materiau_id === null, commande_ligne_id: l.commande_ligne_id ?? null },
      touched: new Set<keyof Line>(['prix_unitaire_ht']), auto: new Set<keyof Line>(), loaded: new Set<keyof Line>(['prix_unitaire_ht']),
    })))
  }, [detail.data, editId])

  const setH = <K extends keyof Head>(k: K, v: Head[K]) => setHead((s) => reduceAuto(s, k, v, true, headRules, { clients }))
  const setL = <K extends keyof Line>(i: number, k: K, v: Line[K]) =>
    setLines((ls) => ls.map((s, j) => {
      if (j !== i) return s
      const next = reduceAuto(s, k, v, true, lineRules, { produits })
      // Another article is no longer the order's line (nor its service): the server matches it to the order again
      return k === 'produit_id' && v !== s.values.produit_id ? { ...next, values: { ...next.values, commande_ligne_id: undefined, service: false } } : next
    }))

  const [orderNote, setOrderNote] = useState('')
  const asked = useRef<number | null>(null)
  /** Lines that came from an order leave with it; typed ones stay. */
  const clearOrderLines = () => {
    asked.current = null
    setLines((ls) => { const kept = ls.filter((l) => !l.values.commande_ligne_id); return kept.length ? kept : [newLine()] })
  }
  /** Choosing an order fills what is still to deliver on it, at the order's prices. */
  async function pickOrder(id: number | null) {
    setH('commande_id', id); setOrderNote(''); clearOrderLines()
    if (id == null) return
    asked.current = id
    try {
      const rows = await api<{ id: number; produit_id: number | null; designation: string; reste: number; prix_unitaire_ht: number | null; avec_of?: boolean }[]>(`/api/bl/commande/${id}/restes`)
      if (asked.current !== id) return   // another order was chosen meanwhile
      // A made-to-order product (no stock article, or already launched for this order) leaves with its work order's delivery note.
      const due = (Array.isArray(rows) ? rows : []).filter((r) => {
        const p = produits.find((x) => x.id === r.produit_id)
        return r.reste > 0 && !r.avec_of && !(p && !p.materiau_id && !p.est_service)
      })
      if (!due.length) return setOrderNote(t('delivery.orderNothing'))
      const filled: AutoState<Line>[] = due.map((r) => ({
        values: { produit_id: r.produit_id, designation: r.designation, unite: produits.find((x) => x.id === r.produit_id)?.unite ?? undefined, quantite: Number(r.reste), prix_unitaire_ht: Number(r.prix_unitaire_ht ?? 0), remise_pct: 0, service: r.produit_id == null, commande_ligne_id: r.id },
        touched: new Set<keyof Line>(['prix_unitaire_ht']), auto: new Set<keyof Line>(), loaded: new Set<keyof Line>(['prix_unitaire_ht']),
      }))
      setLines((ls) => [...filled, ...ls.filter((l) => !l.values.commande_ligne_id && (l.values.produit_id != null || l.values.designation.trim() !== ''))])
      setOrderNote(t('delivery.orderFilled', { n: filled.length }))
    } catch (e) { setError((e as Error).message) }
  }
  const clientOptions = useMemo<Option[]>(() => clients.map((c) => ({ value: c.id, label: c.nom, hint: c.ville ?? c.code ?? undefined, keywords: [c.code ?? ''] })), [clients])
  const orderOptions = useMemo<Option[]>(
    () => commandes.filter((c) => c.client_id === h.client_id && c.statut_global !== 'ANNULEE' && c.statut !== 'ANNULEE').map((c) => ({ value: c.id, label: c.numero, hint: c.date_commande })),
    [commandes, h.client_id],
  )
  const produitOptions = useMemo<Option[]>(() => produits.map((p) => ({ value: p.id, label: p.nom, hint: p.code ?? undefined, group: p.famille ?? undefined, keywords: [p.code ?? ''] })), [produits])
  const fmt = (n: number) => money(n, 'TND', i18n.language)

  // A product that is not in the catalogue yet is created from here, with its stock, and sold at once.
  const canCreateProducts = ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase())
  const [askProd, setAskProd] = useState<{ row: number; nom: string } | null>(null)
  async function productCreated(id: number) {
    const row = askProd?.row
    setAskProd(null)
    const fresh = (await produitsQ.refetch()).data ?? produits
    setLines((ls) => ls.map((s, j) => (j === row ? reduceAuto(s, 'produit_id', id, true, lineRules, { produits: fresh }) : s)))
  }
  /** The same product on two lines draws on the same stock. */
  const askedOf = (pid: number | null) => lines.reduce((s, l) => s + (l.values.produit_id === pid ? l.values.quantite ?? 0 : 0), 0)

  const gridCols: GridCol<Line>[] = [
    { id: 'produit_id', header: t('delivery.item'), kind: 'select', width: 'w-52', value: (l) => l.produit_id, options: produitOptions, loading: produitsQ.isLoading, ariaLabel: t('delivery.item'), placeholder: t('delivery.itemPlaceholder'), storageKey: 'bl-item', onCreate: canCreateProducts ? (row, nom) => setAskProd({ row, nom }) : undefined },
    { id: 'designation', header: t('delivery.designation'), kind: 'text', value: (l) => l.designation, ariaLabel: t('delivery.designation') },
    { id: 'unite', header: t('delivery.unit'), kind: 'readonly', width: 'w-16', value: (l) => l.unite },
    { id: 'quantite', header: t('delivery.qty'), kind: 'number', align: 'right', width: 'w-20', value: (l) => l.quantite, ariaLabel: t('delivery.qty') },
    { id: 'stock', header: t('stk.column'), kind: 'custom', width: 'w-40', value: () => null, render: (l) => <ProductStock produitId={l.produit_id} nom={l.designation} service={l.service || produits.find((p) => p.id === l.produit_id)?.est_service === true} asked={askedOf(l.produit_id)} /> },
    { id: 'prix_unitaire_ht', header: t('delivery.unitPrice'), kind: 'number', align: 'right', width: 'w-32', value: (l) => l.prix_unitaire_ht, ariaLabel: t('delivery.unitPrice') },
    { id: 'remise_pct', header: t('delivery.discount'), kind: 'number', align: 'right', width: 'w-24', value: (l) => l.remise_pct, ariaLabel: t('delivery.discount') },
    { id: 'total', header: t('delivery.lineTotal'), kind: 'readonly', align: 'right', width: 'w-32', value: (l) => lineHt(l), render: (l) => fmt(lineHt(l)) },
  ]

  const valid = lines.filter((l) => (l.values.produit_id != null || (l.values.service && l.values.designation.trim() !== '')) && (l.values.quantite ?? 0) > 0)
  const estimate = valid.reduce((s, l) => s + lineHt(l.values), 0)

  const [previewing, setPreviewing] = useState(false)
  async function preview() {
    setError('')
    if (h.client_id == null) return needCustomer()
    if (valid.length === 0) return setError(t('delivery.needLine'))
    const body: BLStockPayload = {
      client_id: h.client_id, commande_id: h.commande_id, date_livraison: h.date_livraison || isoToday(),
      destinataire: h.destinataire.trim() || null, adresse: h.adresse.trim() || null, notes: h.notes.trim() || null,
      lignes: lignesOf(),
    }
    setPreviewing(true)
    try { await previewPdf('/api/bl/stock/preview/pdf?avec_prix=1', { body, title: t('delivery.previewTitle'), draft: true }) }
    catch (e) { setError((e as Error).message) }
    finally { setPreviewing(false) }
  }

  function lignesOf() {
    return valid.map(({ values: l, touched }) => ({
      produit_id: l.produit_id, designation: l.designation.trim(), quantite: l.quantite as number, remise_pct: l.remise_pct ?? 0,
      ...(l.commande_ligne_id ? { commande_ligne_id: l.commande_ligne_id } : {}),
      ...(touched.has('prix_unitaire_ht') && l.prix_unitaire_ht != null ? { prix_unitaire_ht: l.prix_unitaire_ht } : {}),
    }))
  }

  async function save() {
    setError('')
    if (h.client_id == null) return needCustomer()
    if (valid.length === 0) return setError(t('delivery.needLine'))
    const lignesBody = lignesOf()
    if (editId) {
      try {
        await update.mutateAsync({ date_livraison: h.date_livraison || isoToday(), destinataire: h.destinataire.trim() || null, adresse: h.adresse.trim() || null, notes: h.notes.trim() || null, lignes: lignesBody })
        draft.clear()
        navigate(`/sales/delivery/${editId}`)
      } catch (e) { setError((e as Error).message) }
      return
    }
    const body: BLStockPayload = {
      client_id: h.client_id, commande_id: h.commande_id, date_livraison: h.date_livraison || isoToday(),
      destinataire: h.destinataire.trim() || null, adresse: h.adresse.trim() || null, notes: h.notes.trim() || null,
      lignes: lignesBody,
    }
    try {
      const res = await create.mutateAsync(body)
      draft.clear()
      navigate(`/sales/delivery/${res.id}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (editId && detail.isLoading) return <p className="text-muted">{t('delivery.loading')}</p>
  if (editId && detail.data && detail.data.statut !== 'DRAFT')
    return (
      <div className="mt-12 text-center">
        <p className="mb-3 font-medium">{t('delivery.draftOnly')}</p>
        <Link to={`/sales/delivery/${editId}`} className="text-accent hover:underline">{t('delivery.backToList')}</Link>
      </div>
    )

  return (
    <div>
      <PageHeader back={{ to: '/sales/delivery', label: t('nav.i.delivery') }} title={editId ? t('delivery.edit') : t('delivery.new')} />
      <div className="max-w-6xl space-y-6">
        <DraftBanner draft={draft} onRestore={(s) => { setHead(asTyped(s.head)); setLines(s.lines.map(asTyped)) }} />
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field required label={t('delivery.customer')} htmlFor="bl-client">
              <SmartSelect id="bl-client" options={clientOptions} loading={clientsQ.isLoading} value={h.client_id} clearable disabled={editId != null}
                onChange={(v) => { setH('client_id', v === null ? null : Number(v)); setH('commande_id', null); setOrderNote(''); clearOrderLines() }} />
            </Field>
            <Field label={t('delivery.order')} htmlFor="bl-commande">
              <SmartSelect id="bl-commande" options={orderOptions} value={h.commande_id} placeholder={t('delivery.orderNone')} clearable disabled={h.client_id == null || editId != null}
                onChange={(v) => void pickOrder(v === null ? null : Number(v))} />
              {orderNote && <p role="status" className="mt-1 text-sm text-muted">{orderNote}</p>}
            </Field>
            <Field label={t('delivery.recipient')} htmlFor="bl-dest"><AutoInput id="bl-dest" value={h.destinataire} auto={head.auto.has('destinataire')} onChange={(e) => setH('destinataire', e.target.value)} /></Field>
            <Field label={t('delivery.date')} htmlFor="bl-date"><DateInput id="bl-date" value={h.date_livraison} onChange={(e) => setH('date_livraison', e.target.value)} className={inputCls} /></Field>
            <Field label={t('delivery.address')} htmlFor="bl-adresse" className="sm:col-span-2"><AutoInput id="bl-adresse" value={h.adresse} auto={head.auto.has('adresse')} onChange={(e) => setH('adresse', e.target.value)} /></Field>
          </div>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-3 text-base font-semibold">{t('delivery.lines')}</h2>
          <LineGrid
            rows={lines.map((l) => l.values)}
            columns={gridCols}
            minWidth="min-w-[1080px]"
            isAuto={(i, col) => lines[i]?.auto.has(col as keyof Line) ?? false}
            addLabel={t('delivery.addLine')}
            removeLabel={t('delivery.removeLine')}
            onAdd={() => setLines((ls) => [...ls, newLine()])}
            onRemove={(i) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))}
            onCell={(i, col, v) => setL(i, col as keyof Line, (col === 'produit_id' ? (v == null ? null : Number(v)) : v) as never)}
          />
          {askProd && <NewProductDialog key={`${askProd.row}:${askProd.nom}`} nom={askProd.nom} onClose={() => setAskProd(null)} onCreated={(id) => void productCreated(id)} />}
          <p className="mt-3 text-sm text-muted">{t('delivery.priceHint')}</p>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <Field label={t('delivery.notes')} htmlFor="bl-notes"><textarea id="bl-notes" rows={3} value={h.notes} onChange={(e) => setH('notes', e.target.value)} className={inputCls} /></Field>
        </section>
        {error && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{error}</p>}
      </div>

      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-2 sm:gap-4 sm:px-6 sm:py-3">
        <p className="flex gap-2"><span className="text-muted">{t('delivery.estimate')}</span><span data-testid="estimate" className="num font-semibold">{fmt(estimate)}</span></p>
        <div className="ms-auto flex shrink-0 gap-2 sm:gap-3">
          <button type="button" onClick={preview} disabled={previewing} aria-label={previewing ? t('common.loading') : t('pdf.preview')} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-60 sm:px-4"><Eye size={16} aria-hidden /><span className="hidden sm:inline">{previewing ? t('common.loading') : t('pdf.preview')}</span></button>
          <button type="button" onClick={save} disabled={create.isPending || update.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('delivery.saveDraft')}</button>
        </div>
      </div>
    </div>
  )
}
