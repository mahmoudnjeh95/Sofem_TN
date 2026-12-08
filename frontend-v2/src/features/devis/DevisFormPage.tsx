import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Eye } from 'lucide-react'
import { useT } from '../../i18n'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { SmartSelect, type Option } from '../../components/smart-select'
import { reduceAuto, type AutoState } from '../../lib/autofill'
import { api } from '../../lib/api'
import { addDays, isoToday } from '../../lib/dates'
import { money } from '../../lib/format'
import { useClients, useProduits, useRates } from '../../lib/queries'
import { computeTotals } from '../../lib/totals'
import { previewPdf } from '../../lib/pdfViewer'
import { useCreateDevis, useDevis, useUpdateDevis, type DevisPayload } from './devisApi'
import { headRules, lineRules, type Head, type Line } from './devisRules'
import { DateInput } from '../../components/DateInput'

const PROSPECT = 'prospect'
const newLine = (): AutoState<Line> => ({ values: { produit_id: null, designation: '', quantite: 1 }, touched: new Set(), auto: new Set() })

function initialHead(): AutoState<Head> {
  const today = isoToday()
  return reduceAuto<Head>(
    { values: { client_id: null, client_nom: '', date_devis: '', date_validite: '', notes: '' }, touched: new Set(), auto: new Set() },
    'date_devis', today, false, headRules, null,
  )
}

export function DevisFormPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const clientsQ = useClients()
  const clients = useMemo(() => clientsQ.data ?? [], [clientsQ.data])
  const produitsQ = useProduits()
  const produits = useMemo(() => produitsQ.data ?? [], [produitsQ.data])
  const rates = useRates()
  const create = useCreateDevis()
  const editId = Number(useParams().id) || null
  const existing = useDevis(editId ?? NaN)
  const update = useUpdateDevis(editId ?? 0)
  const qc = useQueryClient()
  const [head, setHead] = useState(initialHead)
  const [lines, setLines] = useState<AutoState<Line>[]>(() => [newLine()])
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [previewing, setPreviewing] = useState(false)
  const h = head.values

  // Edit mode: load the draft once into the form (header + lines, all treated as typed by the user).
  const loaded = useRef(false)
  useEffect(() => {
    const d = existing.data
    if (!editId || !d || loaded.current) return
    loaded.current = true
    const typed = <T extends object>(values: T): AutoState<T> => ({ values, touched: new Set(Object.keys(values) as (keyof T)[]), auto: new Set() })
    setHead(typed<Head>({ client_id: d.client_id ?? null, client_nom: d.client_id ? '' : (d.client_nom ?? ''), date_devis: d.date_devis ?? '', date_validite: d.date_validite ?? '', notes: d.notes ?? '' }))
    setLines((d.lignes ?? []).length > 0
      ? (d.lignes ?? []).map((l) => typed<Line>({ produit_id: l.produit_id, designation: l.designation, quantite: Number(l.quantite), prix_unitaire_ht: Number(l.prix_unitaire_ht) }))
      : [newLine()])
  }, [editId, existing.data])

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

  const setH = <K extends keyof Head>(k: K, v: Head[K]) => setHead((s) => reduceAuto(s, k, v, true, headRules, null))
  const setL = <K extends keyof Line>(i: number, k: K, v: Line[K]) =>
    setLines((ls) => ls.map((s, j) => (j === i ? reduceAuto(s, k, v, true, lineRules, { produits }) : s)))

  const clientOptions = useMemo<Option[]>(() => {
    const o: Option[] = clients.map((c) => ({ value: c.id, label: c.nom, hint: c.ville ?? c.code ?? undefined, keywords: [c.code ?? ''] }))
    if (h.client_nom) o.unshift({ value: PROSPECT, label: h.client_nom, hint: t('quotes.prospect') })
    return o
  }, [clients, h.client_nom, t])
  const produitOptions = useMemo<Option[]>(
    () => produits.map((p) => ({ value: p.id, label: p.nom, hint: p.code ?? undefined, group: p.famille ?? undefined, keywords: [p.code ?? ''] })),
    [produits],
  )
  const client = clients.find((c) => c.id === h.client_id)

  const validLines = lines.map((l) => l.values).filter((l) => l.designation.trim() !== '')
  const totals = computeTotals(validLines.reduce((s, l) => s + (l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0), 0), rates)
  const fmt = (n: number) => money(n, 'TND', i18n.language)

  const gridCols: GridCol<Line>[] = [
    { id: 'produit_id', header: t('quotes.item'), kind: 'select', width: 'w-64', value: (l) => l.produit_id, options: produitOptions, loading: produitsQ.isLoading, ariaLabel: t('quotes.item'), placeholder: t('quotes.itemPlaceholder'), storageKey: 'devis-item' },
    { id: 'designation', header: t('quotes.designation'), kind: 'text', value: (l) => l.designation, ariaLabel: t('quotes.designation') },
    { id: 'unite', header: t('quotes.unit'), kind: 'readonly', width: 'w-24', value: (l) => l.unite },
    { id: 'quantite', header: t('quotes.qty'), kind: 'number', align: 'right', width: 'w-24', value: (l) => l.quantite, ariaLabel: t('quotes.qty') },
    { id: 'prix_unitaire_ht', header: t('quotes.unitPrice'), kind: 'number', align: 'right', width: 'w-40', value: (l) => l.prix_unitaire_ht, ariaLabel: t('quotes.unitPrice') },
    { id: 'total', header: t('quotes.lineTotal'), kind: 'readonly', align: 'right', width: 'w-40', value: (l) => (l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0), render: (l) => fmt((l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0)) },
  ]

  // Lines typed by hand (no catalogue article) can be quoted, but cannot be delivered from stock,
  // produced or invoiced from a delivery: say so now, not when the order is stuck.
  const freeText = validLines.filter((l) => l.produit_id == null)

  async function createClient(nom: string) {
    setInfo('')
    try {
      const r = await api<{ id: number }>('/api/clients', { method: 'POST', body: { nom: nom.trim() } })
      await qc.invalidateQueries({ queryKey: ['clients'] })
      setH('client_nom', '')
      setH('client_id', r.id)
      setInfo(t('quotes.clientCreated', { nom: nom.trim() }))
    } catch {
      // No right to create customers (or the server refused): keep it as a prospect name.
      // The customer record is created when the accepted quote is converted into an order.
      setH('client_id', null)
      setH('client_nom', nom)
      setInfo(t('quotes.prospectKept'))
    }
  }

  function buildBody(): DevisPayload | null {
    if (validLines.length === 0) { setError(t('quotes.needLine')); return null }
    const bad = validLines.findIndex((l) => !(Number(l.quantite) > 0) || Number(l.prix_unitaire_ht ?? 0) < 0)
    if (bad >= 0) { setError(t('quotes.badLine', { n: bad + 1 })); return null }
    return {
      client_id: h.client_id, client_nom: h.client_id ? null : h.client_nom.trim() || null,
      date_devis: h.date_devis || isoToday(), date_validite: h.date_validite || addDays(h.date_devis || isoToday(), 30), notes: h.notes,
      lignes: validLines.map((l) => ({ produit_id: l.produit_id, designation: l.designation.trim(), quantite: l.quantite ?? 0, prix_unitaire_ht: l.prix_unitaire_ht ?? 0 })),
    }
  }

  async function save() {
    setError('')
    const body = buildBody()
    if (!body) return
    try {
      if (editId) {
        await update.mutateAsync(body)
        navigate(`/sales/quotes/${editId}`, { state: { flash: t('quotes.saved') } })
      } else {
        const res = await create.mutateAsync(body)
        navigate(`/sales/quotes/${res.id}`, { state: { flash: t('quotes.created', { numero: res.numero }) } })
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function preview() {
    setError('')
    const body = buildBody()
    if (!body) return
    setPreviewing(true)
    try {
      await previewPdf('/api/devis/preview/pdf', { body, title: t('quotes.previewTitle'), draft: true })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPreviewing(false)
    }
  }

  const busy = create.isPending || update.isPending

  const none = t('quotes.customerCard.none')
  return (
    <div>
      <PageHeader back={{ to: '/sales/quotes', label: t('nav.i.quotes') }} title={editId ? t('quotes.editTitle', { numero: existing.data?.numero ?? '' }) : t('quotes.new')} />
      <div className="max-w-6xl space-y-6">
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('quotes.customer')} htmlFor="q-client" className="sm:col-span-2">
              <SmartSelect
                id="q-client" options={clientOptions} loading={clientsQ.isLoading} placeholder={t('quotes.customerPlaceholder')} clearable
                value={h.client_id ?? (h.client_nom ? PROSPECT : null)}
                onChange={(v) => { setH('client_id', typeof v === 'number' ? v : null); if (v !== PROSPECT) setH('client_nom', '') }}
                onCreate={(qy) => { void createClient(qy) }}
              />
            </Field>
            {info && <p role="status" className="text-sm text-success sm:col-span-2">{info}</p>}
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
            <Field label={t('quotes.date')} htmlFor="q-date"><DateInput id="q-date" value={h.date_devis} onChange={(e) => setH('date_devis', e.target.value)} className={inputCls} /></Field>
            <Field label={t('quotes.validUntil')} htmlFor="q-valid">
              <AutoInput id="q-valid" type="date" value={h.date_validite} auto={head.auto.has('date_validite')} onChange={(e) => setH('date_validite', e.target.value)} />
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-3 text-base font-semibold">{t('quotes.lines')}</h2>
          <LineGrid
            rows={lines.map((l) => l.values)}
            columns={gridCols}
            isAuto={(i, col) => lines[i]?.auto.has(col as keyof Line) ?? false}
            addLabel={t('quotes.addLine')}
            removeLabel={t('quotes.removeLine')}
            onAdd={() => setLines((ls) => [...ls, newLine()])}
            onRemove={(i) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))}
            onCell={(i, col, v) => setL(i, col as keyof Line, (col === 'produit_id' ? (v == null ? null : Number(v)) : v) as never)}
          />
          <p className="mt-3 text-sm text-muted">{t('quotes.autoHint')}</p>
          {freeText.length > 0 && (
            <p role="status" data-testid="free-text-warning" className="mt-3 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">
              {t('quotes.freeTextWarn', { lines: freeText.map((l) => `« ${l.designation.trim()} »`).join(', ') })}
            </p>
          )}
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <Field label={t('quotes.notes')} htmlFor="q-notes"><textarea id="q-notes" rows={3} value={h.notes} onChange={(e) => setH('notes', e.target.value)} className={inputCls} /></Field>
        </section>

        {error && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{error}</p>}
      </div>

      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex items-center justify-between gap-3 border-t border-line bg-surface px-4 py-2 sm:flex-wrap sm:gap-x-4 sm:px-6 sm:py-3">
        <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <div className="hidden gap-2 sm:flex"><dt className="text-muted">{t('quotes.subtotal')}</dt><dd data-testid="total-ht" className="num">{fmt(totals.ht)}</dd></div>
          <div className="hidden gap-2 sm:flex"><dt className="text-muted">{t('quotes.fodec')}</dt><dd data-testid="total-fodec" className="num">{fmt(totals.fodec)}</dd></div>
          <div className="hidden gap-2 sm:flex"><dt className="text-muted">{t('quotes.vat')}</dt><dd data-testid="total-tva" className="num">{fmt(totals.tva)}</dd></div>
          <div className="hidden gap-2 sm:flex"><dt className="text-muted">{t('quotes.stamp')}</dt><dd data-testid="total-timbre" className="num">{fmt(totals.timbre)}</dd></div>
          <div className="flex gap-2 text-base font-semibold sm:text-lg"><dt className="sr-only sm:not-sr-only">{t('quotes.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(totals.ttc)}</dd></div>
        </dl>
        <div className="flex shrink-0 gap-2 sm:gap-3">
          {/* Phones: the back link at the top already cancels; keep the bar to one row. */}
          <button type="button" onClick={() => navigate(editId ? `/sales/quotes/${editId}` : '/sales/quotes')} className="hidden rounded-md border border-line px-4 py-2 font-medium hover:border-accent sm:inline-flex">{t('common.cancel')}</button>
          <button type="button" onClick={preview} disabled={previewing} aria-label={previewing ? t('common.loading') : t('pdf.preview')} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-60 sm:px-4"><Eye size={16} aria-hidden /><span className="hidden sm:inline">{previewing ? t('common.loading') : t('pdf.preview')}</span></button>
          <button type="button" onClick={save} disabled={busy} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{busy ? t('common.saving') : t('quotes.saveDraft')}</button>
        </div>
      </div>
    </div>
  )
}
