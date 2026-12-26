import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Eye } from 'lucide-react'
import { useT } from '../../i18n'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { SmartSelect, type Option } from '../../components/smart-select'
import { asTyped, reduceAuto, type AutoState } from '../../lib/autofill'
import { api, getSession } from '../../lib/api'
import { addDays, isoToday } from '../../lib/dates'
import { money } from '../../lib/format'
import { NewProductDialog } from '../../components/NewProductDialog'
import { ProductStock } from '../../components/ProductStock'
import { useClients, useProduits, useRates } from '../../lib/queries'
import { computeDocTotals, r3 } from '../../lib/totals'
import { previewPdf } from '../../lib/pdfViewer'
import { isVersionConflict } from '../../lib/version'
import { creditWarning, useClientSituation, useCreateDevis, useDevis, useUpdateDevis, type DevisPayload } from './devisApi'
import { useCreateCommande, type CommandePayload } from '../commandes/commandesApi'
import { headRules, lineRules, type Head, type Line } from './devisRules'
import { PriceHistory } from './PriceHistory'
import { DateInput } from '../../components/DateInput'
import { DraftBanner } from '../../components/DraftBanner'
import { useDraft } from '../../lib/useDraft'

const PROSPECT = 'prospect'
const newLine = (): AutoState<Line> => ({ values: { produit_id: null, designation: '', quantite: 1 }, touched: new Set(), auto: new Set() })

/** A quote, or a sales order entered directly (the customer orders without a quote). */
type Mode = 'quote' | 'order'
/** Orders: the second date is the planned delivery, never filled automatically. */
const rulesFor = (mode: Mode) => (mode === 'quote' ? headRules : [])

function initialHead(mode: Mode): AutoState<Head> {
  const today = isoToday()
  return reduceAuto<Head>(
    { values: { client_id: null, client_nom: '', date_devis: '', date_validite: '', notes: '' }, touched: new Set(), auto: new Set() },
    'date_devis', today, false, rulesFor(mode), null,
  )
}

export function DevisFormPage() {
  return <SalesDocForm mode="quote" />
}

/** New sales order without a quote: same lines, and articles typed as new become catalogue products on confirmation. */
export function CommandeFormPage() {
  return <SalesDocForm mode="order" />
}

function SalesDocForm({ mode }: { mode: Mode }) {
  const { t, i18n } = useT()
  const isOrder = mode === 'order'
  const navigate = useNavigate()
  const clientsQ = useClients()
  const clients = useMemo(() => clientsQ.data ?? [], [clientsQ.data])
  const produitsQ = useProduits()
  const produits = useMemo(() => produitsQ.data ?? [], [produitsQ.data])
  const rates = useRates()
  const create = useCreateDevis()
  const createOrder = useCreateCommande()
  const canCreateProducts = ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase())
  const paramId = Number(useParams().id) || null
  const [searchParams] = useSearchParams()
  const editId = isOrder ? null : paramId
  // "Duplicate": /sales/quotes/new?from=12 starts a NEW quote from the lines and customer of quote 12.
  const fromId = isOrder || editId ? null : Number(searchParams.get('from')) || null
  const sourceId = editId ?? fromId
  const existing = useDevis(sourceId ?? NaN)
  // The version the form was loaded with: pinned, so a background refresh cannot hide that someone else saved since.
  const [loadedVersion, setLoadedVersion] = useState<number | undefined>()
  const update = useUpdateDevis(editId ?? 0, loadedVersion)
  const [conflict, setConflict] = useState(false)
  const qc = useQueryClient()
  const [head, setHead] = useState(() => {
    // "New quote / order" from a customer page: that customer is already chosen.
    const init = initialHead(mode)
    const client = Number(searchParams.get('client')) || null
    return client && !sourceId ? { ...init, values: { ...init.values, client_id: client } } : init
  })
  const [lines, setLines] = useState<AutoState<Line>[]>(() => [newLine()])
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [previewing, setPreviewing] = useState(false)
  const h = head.values

  // Edit mode: load the draft once into the form (header + lines, all treated as typed by the user).
  // Done once, while rendering (React's "adjust state when data arrives" pattern), not in an effect.
  const [loaded, setLoaded] = useState(false)
  // Unsaved-work protection: leaving with changes asks first. New documents are also autosaved
  // locally (header + lines) and offered back after a reload.
  const snapshot = { head: head.values, lines: lines.map((l) => l.values) }
  const draft = useDraft(snapshot, { key: `${isOrder ? 'order' : 'quote'}:new`, store: !sourceId, ready: !sourceId || loaded, message: t('draft.leaveAsk') })
  const d = existing.data
  if (sourceId && d && !loaded) {
    setLoaded(true)
    if (editId) setLoadedVersion(d.version)
    const typed = <T extends object>(values: T): AutoState<T> => ({ values, touched: new Set(Object.keys(values) as (keyof T)[]), auto: new Set() })
    // A copy is a new document: dated today, validity recomputed by the form's rules.
    setHead(fromId
      ? { values: { client_id: d.client_id ?? null, client_nom: d.client_id ? '' : (d.client_nom ?? ''), date_devis: isoToday(), date_validite: addDays(isoToday(), 30), notes: d.notes ?? '' },
          touched: new Set<keyof Head>(['client_id', 'client_nom', 'notes']), auto: new Set<keyof Head>(['date_devis', 'date_validite']) }
      : typed<Head>({ client_id: d.client_id ?? null, client_nom: d.client_id ? '' : (d.client_nom ?? ''), date_devis: d.date_devis ?? '', date_validite: d.date_validite ?? '', notes: d.notes ?? '' }))
    if (fromId) setInfo(t('quotes.duplicatedFrom', { numero: d.numero }))
    setLines((d.lignes ?? []).length > 0
      ? (d.lignes ?? []).map((l) => typed<Line>({ produit_id: l.produit_id, designation: l.designation, quantite: Number(l.quantite), prix_unitaire_ht: Number(l.prix_unitaire_ht), nouveau_produit: !!l.nouveau_produit && l.produit_id == null }))
      : [newLine()])
  }

  // Price each catalogue line with the pricing engine (customer / volume conditions), like delivery notes do.
  // Never touches a price the user typed; on any failure the catalogue price simply stays.
  const priced = useRef<Record<number, string>>({})
  useEffect(() => {
    const timer = setTimeout(() => {
      lines.forEach((l, i) => {
        const pid = l.values.produit_id
        const base = produits.find((p) => p.id === pid)?.prix_vente_ht
        if (pid == null || base == null || l.touched.has('prix_unitaire_ht')) return
        const qty = l.values.quantite ?? 1
        const key = `${h.client_id}|${pid}|${qty}`
        if (priced.current[i] === key) return
        priced.current[i] = key
        const startPrice = l.values.prix_unitaire_ht
        api<{ unit_price: number }>('/api/pricing/quote', { method: 'POST', body: { produit_id: pid, client_id: h.client_id, quantity: qty, base_price: Number(base) } })
          .then((r) => setLines((ls) => ls.map((s, j) => (j === i && priced.current[i] === key && s.values.produit_id === pid && !s.touched.has('prix_unitaire_ht') && s.values.prix_unitaire_ht === startPrice && s.values.prix_unitaire_ht !== r.unit_price ? reduceAuto(s, 'prix_unitaire_ht', r.unit_price, false, lineRules, { produits }) : s))))
          .catch(() => { delete priced.current[i] })
      })
    }, 250)
    return () => clearTimeout(timer)
  }, [lines, h.client_id, produits])

  const setH = <K extends keyof Head>(k: K, v: Head[K]) => setHead((s) => reduceAuto(s, k, v, true, rulesFor(mode), null))
  const setL = <K extends keyof Line>(i: number, k: K, v: Line[K]) =>
    setLines((ls) => ls.map((s, j) => {
      if (j !== i) return s
      const next = reduceAuto(s, k, v, true, lineRules, { produits })
      // Choosing (or clearing) a catalogue article ends a "new product" line.
      return k === 'produit_id' && next.values.nouveau_produit ? { ...next, values: { ...next.values, nouveau_produit: false } } : next
    }))
  /** Not in the catalogue: those allowed to create products get the product popup; the others
   *  (or "later" in the popup) quote it as a new product, created once the customer orders. */
  const [askProd, setAskProd] = useState<{ row: number; nom: string } | null>(null)
  const newProduct = (i: number, name: string) => {
    if (canCreateProducts) { setInfo(''); setAskProd({ row: i, nom: name }) } else markNewProduct(i, name)
  }
  async function productCreated(id: number, nom: string) {
    const row = askProd?.row
    setAskProd(null)
    if (row === undefined) return
    // The line takes its designation, unit and price from the new catalogue product
    const fresh = (await produitsQ.refetch()).data ?? produits
    setLines((ls) => ls.map((s, j) => (j === row ? reduceAuto(s, 'produit_id', id, true, lineRules, { produits: fresh }) : s)))
    setInfo(t('quotes.productCreated', { nom }))
  }
  const markNewProduct = (i: number, name: string) =>
    setLines((ls) => ls.map((s, j) => {
      if (j !== i) return s
      const cleared = s.values.produit_id == null ? s : reduceAuto(s, 'produit_id', null, true, lineRules, { produits })
      // Filled from the article cell (not typed in the description): picking a catalogue item later replaces it.
      const named = reduceAuto(cleared, 'designation', name.trim(), false, lineRules, { produits })
      return { ...named, values: { ...named.values, nouveau_produit: true } }
    }))

  const clientOptions = useMemo<Option[]>(() => {
    const o: Option[] = clients.map((c) => ({ value: c.id, label: c.nom, hint: c.ville ?? c.code ?? undefined, keywords: [c.code ?? ''] }))
    if (h.client_nom && !isOrder) o.unshift({ value: PROSPECT, label: h.client_nom, hint: t('quotes.prospect') })
    return o
  }, [clients, h.client_nom, isOrder, t])
  const produitOptions = useMemo<Option[]>(
    () => produits.map((p) => ({ value: p.id, label: p.nom, hint: p.code ?? undefined, group: p.famille ?? undefined, keywords: [p.code ?? ''] })),
    [produits],
  )
  const client = clients.find((c) => c.id === h.client_id)
  const basePrices = useMemo(() => new Map(produits.filter((p) => p.prix_vente_ht != null).map((p) => [p.id, Number(p.prix_vente_ht)])), [produits])

  const validLines = lines.map((l) => l.values).filter((l) => l.designation.trim() !== '')
  // Same engine as the server: each line rounded, its product's VAT rate and FODEC flag; a line
  // with no product is a service (no FODEC) unless it is a new product to be created.
  const totals = computeDocTotals(validLines.map((l) => {
    const p = l.produit_id == null ? undefined : produits.find((x) => x.id === l.produit_id)
    return { ht: r3((l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0)), taux_tva: p?.taux_tva, soumis_fodec: p ? p.soumis_fodec !== false : !!l.nouveau_produit }
  }), rates, client)
  const zeroPrice = validLines.filter((l) => !(Number(l.prix_unitaire_ht) > 0))
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  // Credit limit: warn (never block) when this document would push the customer over its limit.
  const situation = useClientSituation(h.client_id)
  const credit = creditWarning(situation.data, totals.ttc)

  const gridCols: GridCol<Line>[] = [
    { id: 'produit_id', header: t('quotes.item'), kind: 'select', width: 'w-52', value: (l) => l.produit_id, options: produitOptions, loading: produitsQ.isLoading, ariaLabel: t('quotes.item'), placeholder: t('quotes.itemPlaceholder'), storageKey: 'devis-item', onCreate: newProduct },
    { id: 'designation', header: t('quotes.designation'), kind: 'text', value: (l) => l.designation, ariaLabel: t('quotes.designation') },
    { id: 'unite', header: t('quotes.unit'), kind: 'readonly', width: 'w-16', value: (l) => l.unite,
      render: (l) => (l.nouveau_produit && l.produit_id == null ? <span data-testid="new-product-tag" className="rounded bg-accent-bg px-1.5 py-0.5 text-xs font-medium text-accent">{t('quotes.newTag')}</span> : l.unite) },
    { id: 'quantite', header: t('quotes.qty'), kind: 'number', align: 'right', width: 'w-20', value: (l) => l.quantite, ariaLabel: t('quotes.qty') },
    { id: 'stock', header: t('stk.column'), kind: 'custom', width: 'w-40', value: () => null, render: (l) => <ProductStock produitId={l.produit_id} nom={l.designation} service={produits.find((p) => p.id === l.produit_id)?.est_service === true} asked={lines.reduce((s, x) => s + (x.values.produit_id === l.produit_id ? x.values.quantite ?? 0 : 0), 0)} /> },
    { id: 'prix_unitaire_ht', header: t('quotes.unitPrice'), kind: 'number', align: 'right', width: 'w-32', value: (l) => l.prix_unitaire_ht, ariaLabel: t('quotes.unitPrice') },
    { id: 'total', header: t('quotes.lineTotal'), kind: 'readonly', align: 'right', width: 'w-32', value: (l) => (l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0), render: (l) => fmt((l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0)) },
  ]

  // Articles typed as new products become catalogue products once ordered; other lines without an
  // article are services (transport, assembly…). Say which is which now, not when the order is stuck.
  const newProducts = validLines.filter((l) => l.produit_id == null && l.nouveau_produit)
  const freeText = validLines.filter((l) => l.produit_id == null && !l.nouveau_produit)
  const names = (ls: Line[]) => ls.map((l) => `« ${l.designation.trim()} »`).join(', ')

  async function createClient(nom: string) {
    setInfo('')
    try {
      const r = await api<{ id: number }>('/api/clients', { method: 'POST', body: { nom: nom.trim() } })
      await qc.invalidateQueries({ queryKey: ['clients'] })
      setH('client_nom', '')
      setH('client_id', r.id)
      setInfo(t('quotes.clientCreated', { nom: nom.trim() }))
    } catch (e) {
      // An order needs a real customer record.
      if (isOrder) { setError((e as Error).message || t('orders.needClient')); return }
      // No right to create customers (or the server refused): keep it as a prospect name.
      // The customer record is created when the accepted quote is converted into an order.
      setH('client_id', null)
      setH('client_nom', nom)
      setInfo(t('quotes.prospectKept'))
    }
  }

  const bodyLines = () => validLines.map((l) => ({
    produit_id: l.produit_id, designation: l.designation.trim(), quantite: l.quantite ?? 0, prix_unitaire_ht: l.prix_unitaire_ht ?? 0,
    ...(l.produit_id == null && l.nouveau_produit ? { nouveau_produit: true } : {}),
  }))
  function checkLines(): boolean {
    if (validLines.length === 0) { setError(t('quotes.needLine')); return false }
    const bad = validLines.findIndex((l) => !(Number(l.quantite) > 0) || Number(l.prix_unitaire_ht ?? 0) < 0)
    if (bad >= 0) { setError(t('quotes.badLine', { n: bad + 1 })); return false }
    return true
  }
  function buildBody(): DevisPayload | null {
    if (!checkLines()) return null
    return {
      client_id: h.client_id, client_nom: h.client_id ? null : h.client_nom.trim() || null,
      date_devis: h.date_devis || isoToday(), date_validite: h.date_validite || addDays(h.date_devis || isoToday(), 30), notes: h.notes,
      lignes: bodyLines(),
    }
  }
  function buildOrderBody(): CommandePayload | null {
    if (h.client_id == null) { setError(t('orders.needClient')); document.getElementById('q-client')?.focus(); return null }
    if (!checkLines()) return null
    return { client_id: h.client_id, date_commande: h.date_devis || isoToday(), date_livraison_prevue: h.date_validite || null, notes: h.notes, ...(h.reference_client?.trim() ? { reference_client: h.reference_client.trim() } : {}), lignes: bodyLines() }
  }

  async function save() {
    setError('')
    if (isOrder) {
      const body = buildOrderBody()
      if (!body) return
      try {
        const res = await createOrder.mutateAsync(body)
        draft.clear()
        navigate(`/sales/orders/${res.id}`, { state: { flash: t('orders.created', { numero: res.numero }), produitsCrees: res.produits_crees ?? [], enAttente: res.produits_en_attente ?? 0 } })
      } catch (e) {
        setError((e as Error).message)
      }
      return
    }
    const body = buildBody()
    if (!body) return
    try {
      if (editId) {
        await update.mutateAsync(body)
        draft.clear()
        navigate(`/sales/quotes/${editId}`, { state: { flash: t('quotes.saved') } })
      } else {
        const res = await create.mutateAsync(body)
        draft.clear()
        navigate(`/sales/quotes/${res.id}`, { state: { flash: t('quotes.created', { numero: res.numero }) } })
      }
    } catch (e) {
      setError((e as Error).message)
      setConflict(isVersionConflict(e))
    }
  }

  /** Someone else saved this quote meanwhile: load their version into the form (the unsaved edits are dropped). */
  async function reloadAfterConflict() {
    await existing.refetch()
    setConflict(false)
    setError('')
    setLoaded(false)
  }

  async function preview() {
    setError('')
    const body = isOrder ? buildOrderBody() : buildBody()
    if (!body) return
    setPreviewing(true)
    try {
      await previewPdf(isOrder ? '/api/commandes-client/preview/pdf' : '/api/devis/preview/pdf', { body, title: t(isOrder ? 'orders.previewTitle' : 'quotes.previewTitle'), draft: true })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPreviewing(false)
    }
  }

  const busy = create.isPending || update.isPending || createOrder.isPending
  const listPath = isOrder ? '/sales/orders' : '/sales/quotes'

  const none = t('quotes.customerCard.none')
  return (
    <div>
      <PageHeader back={{ to: listPath, label: t(isOrder ? 'nav.i.orders' : 'nav.i.quotes') }} title={isOrder ? t('orders.new') : editId ? t('quotes.editTitle', { numero: existing.data?.numero ?? '' }) : t('quotes.new')} />
      <div className="max-w-6xl space-y-6">
        <DraftBanner draft={draft} onRestore={(s) => { setHead(asTyped(s.head)); setLines(s.lines.map(asTyped)) }} />
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field required={isOrder} label={t('quotes.customer')} htmlFor="q-client" className="sm:col-span-2">
              <SmartSelect
                id="q-client" options={clientOptions} loading={clientsQ.isLoading} placeholder={t('quotes.customerPlaceholder')} clearable
                value={h.client_id ?? (h.client_nom ? PROSPECT : null)}
                onChange={(v) => { setH('client_id', typeof v === 'number' ? v : null); if (v !== PROSPECT) setH('client_nom', '') }}
                onCreate={(qy) => { void createClient(qy) }}
              />
            </Field>
            {info && <p role="status" className="text-sm text-success sm:col-span-2">{info}</p>}
            {credit && (
              <p role="alert" data-testid="credit-warning" className="rounded-md bg-warning-bg px-4 py-3 text-sm text-warning sm:col-span-2">
                {t('quotes.creditWarn', { encours: money(credit.encours, 'TND', i18n.language), plafond: money(credit.plafond, 'TND', i18n.language), apres: money(credit.apres, 'TND', i18n.language) })}
              </p>
            )}
            {client && (
              <section role="region" aria-label={t('quotes.customerInfo')} className="rounded-md bg-surface-2 px-4 py-3 text-sm sm:col-span-2">
                <p className="mb-1">{[client.adresse, client.ville].filter(Boolean).join(', ') || none}</p>
                <p className="text-muted">
                  {t('quotes.customerCard.payMode')} : <span className="text-fg">{client.mode_reglement || none}</span>
                  {' · '}{t('quotes.customerCard.delay')} : <span className="text-fg">{client.delai_paiement_jours == null ? none : client.delai_paiement_jours === 0 ? t('common.cash') : t('common.days', { n: client.delai_paiement_jours })}</span>
                  {client.plafond_credit != null && <>{' · '}{t('quotes.customerCard.limit')} : <span className="num text-fg">{money(client.plafond_credit, 'TND', i18n.language, 0)}</span></>}
                </p>
              </section>
            )}
            <Field label={t(isOrder ? 'orders.date' : 'quotes.date')} htmlFor="q-date"><DateInput id="q-date" value={h.date_devis} onChange={(e) => setH('date_devis', e.target.value)} className={inputCls} /></Field>
            {isOrder ? (
              <Field label={t('orders.delivery')} htmlFor="q-valid"><DateInput id="q-valid" value={h.date_validite} onChange={(e) => setH('date_validite', e.target.value)} className={inputCls} /></Field>
            ) : (
              <Field label={t('quotes.validUntil')} htmlFor="q-valid">
                <AutoInput id="q-valid" type="date" value={h.date_validite} auto={head.auto.has('date_validite')} onChange={(e) => setH('date_validite', e.target.value)} />
              </Field>
            )}
            {isOrder && <Field label={t('orders.customerRef')} htmlFor="q-ref"><input id="q-ref" maxLength={80} value={h.reference_client ?? ''} onChange={(e) => setH('reference_client', e.target.value)} className={inputCls} /></Field>}
          </div>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-3 text-base font-semibold">{t('quotes.lines')}</h2>
          <LineGrid
            rows={lines.map((l) => l.values)}
            columns={gridCols}
            minWidth="min-w-[1000px]"
            isAuto={(i, col) => lines[i]?.auto.has(col as keyof Line) ?? false}
            addLabel={t('quotes.addLine')}
            removeLabel={t('quotes.removeLine')}
            onAdd={() => setLines((ls) => [...ls, newLine()])}
            onRemove={(i) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))}
            onCell={(i, col, v) => setL(i, col as keyof Line, (col === 'produit_id' ? (v == null ? null : Number(v)) : v) as never)}
          />
          {askProd && <NewProductDialog key={`${askProd.row}:${askProd.nom}`} nom={askProd.nom} onClose={() => setAskProd(null)} onCreated={productCreated}
            onLater={(nom) => { setAskProd(null); markNewProduct(askProd.row, nom) }} />}
          <PriceHistory clientId={h.client_id} lines={lines.map((l) => l.values)} basePrices={basePrices} copied={!!fromId} onUse={(i, price) => setL(i, 'prix_unitaire_ht', price)} />
          <p className="mt-3 text-sm text-muted">{t('quotes.autoHint')} {t('quotes.newProductHint')}</p>
          {newProducts.length > 0 && (
            <p role="status" data-testid="new-products-info" className="mt-3 rounded-md bg-accent-bg px-3 py-2 text-sm text-accent">
              {t(isOrder ? (canCreateProducts ? 'orders.newProductsInfo' : 'orders.newProductsInfoAsk') : 'quotes.newProductsInfo', { lines: names(newProducts) })}
            </p>
          )}
          {zeroPrice.length > 0 && (
            <p role="status" data-testid="zero-price-warning" className="mt-3 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">
              {t('quotes.zeroPrice', { lines: names(zeroPrice) })}
            </p>
          )}
          {freeText.length > 0 && (
            <p role="status" data-testid="free-text-warning" className="mt-3 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">
              {t(isOrder ? 'orders.serviceLines' : 'quotes.freeTextWarn', { lines: names(freeText) })}
            </p>
          )}
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <Field label={t('quotes.notes')} htmlFor="q-notes"><textarea id="q-notes" rows={3} value={h.notes} onChange={(e) => setH('notes', e.target.value)} className={inputCls} /></Field>
        </section>

        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md bg-danger-bg px-4 py-3 text-danger">
            <span>{error}</span>
            {conflict && <button type="button" onClick={() => void reloadAfterConflict()} className="rounded-md border border-danger px-3 py-1 text-sm font-medium hover:bg-surface">{t('conflict.reload')}</button>}
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-2 sm:gap-x-4 sm:px-6 sm:py-3">
        <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <div className="hidden gap-2 sm:flex"><dt className="text-muted">{t('quotes.subtotal')}</dt><dd data-testid="total-ht" className="num">{fmt(totals.ht)}</dd></div>
          <div className="hidden gap-2 sm:flex"><dt className="text-muted">{t('quotes.fodec')}</dt><dd data-testid="total-fodec" className="num">{fmt(totals.fodec)}</dd></div>
          <div className="hidden gap-2 sm:flex"><dt className="text-muted">{t('quotes.vat')}{totals.recap.length > 1 ? ` (${totals.recap.map((g) => `${g.taux} %`).join(' · ')})` : ''}</dt><dd data-testid="total-tva" className="num">{fmt(totals.tva)}</dd></div>
          <div className="hidden gap-2 sm:flex"><dt className="text-muted">{t('quotes.stamp')}</dt><dd data-testid="total-timbre" className="num">{fmt(totals.timbre)}</dd></div>
          <div className="flex gap-2 text-base font-semibold sm:text-lg"><dt>{t('quotes.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(totals.ttc)}</dd></div>
          {/* Phones: the breakdown on one short line under the total, so the customer sees what the VAT adds. */}
          <div data-testid="total-breakdown-mobile" className="w-full text-xs text-muted sm:hidden">
            {[`${t('quotes.subtotal')} ${fmt(totals.ht)}`, totals.fodec ? `${t('quotes.fodec')} ${fmt(totals.fodec)}` : '',
              `${t('quotes.vat')} ${fmt(totals.tva)}`, totals.timbre ? `${t('quotes.stamp')} ${fmt(totals.timbre)}` : ''].filter(Boolean).join(' · ')}
          </div>
        </dl>
        <div className="ms-auto flex shrink-0 gap-2 sm:gap-3">
          {/* Phones: the back link at the top already cancels; keep the bar to one row. */}
          <button type="button" onClick={() => navigate(editId ? `/sales/quotes/${editId}` : listPath)} className="hidden rounded-md border border-line px-4 py-2 font-medium hover:border-accent sm:inline-flex">{t('common.cancel')}</button>
          <button type="button" onClick={preview} disabled={previewing} aria-label={previewing ? t('common.loading') : t('pdf.preview')} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-60 sm:px-4"><Eye size={16} aria-hidden /><span className="hidden sm:inline">{previewing ? t('common.loading') : t('pdf.preview')}</span></button>
          <button type="button" onClick={save} disabled={busy} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{busy ? t('common.saving') : t(isOrder ? 'orders.confirmCreate' : 'quotes.saveDraft')}</button>
        </div>
      </div>
    </div>
  )
}
