import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FileDown } from 'lucide-react'
import { useT } from '../../i18n'
import { Field, inputCls } from '../../components/Field'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { PageHeader } from '../../components/PageHeader'
import { PurchaseFlow } from '../../components/DocFlow'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError } from '../../lib/api'
import { previewPdf } from '../../lib/pdfViewer'
import { money, fmtDate } from '../../lib/format'
import { useAnnulerDP, useCommanderDP, useDPDetail, useSaveOffre, type DPLigne } from './achatsApi'
import { DateInput } from '../../components/DateInput'

type Cell = { prix?: number; delai?: number }
type Offers = Record<number, Record<number, Cell>> // supplier -> ligne -> cell
const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'

export function RFQDetailPage() {
  const { t, i18n } = useT()
  const id = Number(useParams().id)
  const { data: dp, isLoading, error, refetch } = useDPDetail(id)
  const saveOffre = useSaveOffre(id)
  const commander = useCommanderDP(id)
  const annuler = useAnnulerDP(id)
  const [offers, setOffers] = useState<Offers>({})
  const [choice, setChoice] = useState<Record<number, number>>({})
  const [delivery, setDelivery] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [created, setCreated] = useState<{ id: number; numero: string; fournisseur: string }[] | null>(null)
  const [skipped, setSkipped] = useState<string[]>([])
  const [asking, setAsking] = useState(false)
  const hydrated = useRef<number | null>(null)
  const fmt = (n: number) => money(n, 'TND', i18n.language)

  useEffect(() => {
    if (!dp || hydrated.current === dp.id) return
    hydrated.current = dp.id
    const o: Offers = {}
    for (const f of dp.fournisseurs) o[f.fournisseur_id] = {}
    for (const l of dp.lignes) for (const [fid, off] of Object.entries(l.offres)) (o[Number(fid)] ??= {})[l.id] = { prix: Number(off.prix_unitaire), delai: off.delai_jours ?? undefined }
    setOffers(o)
  }, [dp])

  const lignes = dp?.lignes ?? []
  const suppliers = dp?.fournisseurs ?? []
  const open = dp?.statut === 'OUVERTE'
  const price = (fid: number, lid: number) => offers[fid]?.[lid]?.prix
  const best = (l: DPLigne): number | null => {
    let bestId: number | null = null, bp = Infinity, bd = Infinity
    for (const s of suppliers) { const p = price(s.fournisseur_id, l.id); if (p == null) continue; const d = offers[s.fournisseur_id]?.[l.id]?.delai ?? 9999; if (p < bp || (p === bp && d < bd)) { bestId = s.fournisseur_id; bp = p; bd = d } }
    return bestId
  }
  const bestPrice = (l: DPLigne) => { const b = best(l); return b == null ? null : (price(b, l.id) ?? null) }
  const chosenFor = (l: DPLigne) => choice[l.id] ?? best(l)
  const totalOf = (fid: number) => lignes.reduce((s, l) => s + (price(fid, l.id) ?? 0) * Number(l.quantite), 0)
  const totalBest = useMemo(() => lignes.reduce((s, l) => s + (bestPrice(l) ?? 0) * Number(l.quantite), 0), [lignes, offers]) // eslint-disable-line react-hooks/exhaustive-deps
  const supplierOptions = suppliers.map((s) => ({ value: s.fournisseur_id, label: s.nom }))

  const setCell = (fid: number, lid: number, patch: Cell) => setOffers((o) => ({ ...o, [fid]: { ...o[fid], [lid]: { ...o[fid]?.[lid], ...patch } } }))

  const cols: GridCol<DPLigne>[] = [
    { id: 'desc', header: t('rfq.description'), kind: 'readonly', value: (l) => l.description, render: (l) => <span className="text-fg">{l.description}</span> },
    { id: 'qty', header: t('rfq.qty'), kind: 'readonly', align: 'right', width: 'w-24', value: (l) => l.quantite, render: (l) => <span className="num text-fg">{l.quantite} {l.unite}</span> },
    { id: 'last', header: t('rfq.lastPrice'), kind: 'readonly', align: 'right', width: 'w-28', value: (l) => l.dernier_prix_min, render: (l) => (l.dernier_prix_min ? <span className="num text-muted">{Number(l.dernier_prix_min)}</span> : '—') },
    ...suppliers.flatMap<GridCol<DPLigne>>((s) => open
      ? [
          { id: `p${s.fournisseur_id}`, header: s.nom, kind: 'number', align: 'right', width: 'w-32', ariaLabel: t('rfq.price', { name: s.nom }), value: (l) => price(s.fournisseur_id, l.id) },
          { id: `d${s.fournisseur_id}`, header: `${s.nom} · ${t('rfq.days')}`, kind: 'number', align: 'right', width: 'w-20', ariaLabel: t('rfq.delay', { name: s.nom }), value: (l) => offers[s.fournisseur_id]?.[l.id]?.delai },
        ]
      : [{ id: `p${s.fournisseur_id}`, header: s.nom, kind: 'readonly', align: 'right', width: 'w-32', value: (l) => price(s.fournisseur_id, l.id), render: (l) => (price(s.fournisseur_id, l.id) != null ? <span className="num text-fg">{price(s.fournisseur_id, l.id)}</span> : '—') }]),
    ...(open ? ([{ id: 'choice', header: t('rfq.chosen'), kind: 'select', width: 'w-48', ariaLabel: t('rfq.chosen'), options: supplierOptions, placeholder: t('rfq.chosenPlaceholder'), value: (l: DPLigne) => chosenFor(l) }] as GridCol<DPLigne>[]) : []),
  ]

  const run = async (fn: () => Promise<unknown>) => { setErr(''); setMsg(''); try { await fn(); return true } catch (e) { setErr((e as Error).message); return false } }

  if (isLoading) return <p className="text-muted">{t('common.loading')}</p>
  if (error instanceof ApiError && error.status === 404) return <div className="mt-12 text-center"><p className="mb-3 font-medium">{t('rfq.notFound')}</p><Link to="/purchasing/rfq" className="text-accent hover:underline">{t('rfq.backToList')}</Link></div>
  if (error || !dp) return <QueryError error={error} onRetry={() => refetch()} />

  const offerBody = (fid: number) => ({
    fournisseur_id: fid,
    offres: lignes.map((l) => { const c = offers[fid]?.[l.id]; return { ligne_id: l.id, prix_unitaire: c?.prix ?? null, ...(c?.prix != null && c.delai != null ? { delai_jours: c.delai } : {}) } }),
  })
  // The server orders at the saved prices: true when the screen differs from them.
  const unsaved = (fid: number) => lignes.some((l) => {
    const saved = l.offres[String(fid)], c = offers[fid]?.[l.id]
    const prix = saved ? Number(saved.prix_unitaire) : undefined
    return c?.prix !== prix || (c?.prix != null && (c.delai ?? null) !== (saved?.delai_jours ?? null))
  })
  async function saveSupplier(fid: number, name: string) {
    const ok = await run(() => saveOffre.mutateAsync(offerBody(fid)))
    if (ok) setMsg(t('rfq.offerSaved', { name }))
  }
  async function order() {
    setErr(''); setMsg('')
    const choix: { ligne_id: number; fournisseur_id: number }[] = []
    for (const l of lignes) {
      const fid = chosenFor(l)
      if (fid == null) continue
      if (price(fid, l.id) == null) return setErr(t('rfq.badChoice', { name: l.description }))
      choix.push({ ligne_id: l.id, fournisseur_id: fid })
    }
    if (choix.length === 0) return setErr(t('rfq.noOffer'))
    try {
      for (const s of suppliers) if (unsaved(s.fournisseur_id)) await saveOffre.mutateAsync(offerBody(s.fournisseur_id))
      const r = await commander.mutateAsync({ choix, ...(delivery ? { date_livraison_prevue: delivery } : {}) })
      setCreated(r.bcs); setSkipped(r.non_commandees)
      setMsg(t('rfq.ordered', { n: r.bcs.length }))
    } catch (e) { setErr((e as Error).message) }
  }

  const bcs = created ?? dp.bcs
  return (
    <div className="max-w-6xl">
      <PageHeader back={{ to: '/purchasing/rfq', label: t('nav.i.rfq') }} title={`${t('doc.rfq')} ${dp.numero}`} subtitle={dp.objet ?? undefined}
        actions={<button type="button" className={btn} onClick={() => run(() => previewPdf(`/api/achats/demandes-prix/${id}/pdf`, { title: `${t('doc.rfq')} ${dp.numero}` }))}><FileDown size={16} aria-hidden />{t('rfq.pdf')}</button>} />
      <PurchaseFlow kind="dp" id={id} />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
        <StatusBadge kind="rfq" value={dp.statut} />
        {dp.date_limite && <span>{t('rfq.deadline')} : <span className="num text-fg">{fmtDate(dp.date_limite)}</span></span>}
      </div>
      {msg && <p role="status" className="mb-4 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      {!open && <p className="mb-4 text-muted">{t('rfq.closed')}</p>}

      <section aria-label={t('rfq.lines')} className="rounded-xl border border-line bg-surface p-5">
        <LineGrid fixedRows rows={lignes} columns={cols} addLabel="" removeLabel="" minWidth="min-w-[900px]" onAdd={() => {}} onRemove={() => {}}
          isBest={(i, c) => c.startsWith('p') && price(Number(c.slice(1)), lignes[i].id) != null && price(Number(c.slice(1)), lignes[i].id) === bestPrice(lignes[i])}
          onCell={(i, c, v) => {
            const lid = lignes[i].id
            if (c === 'choice') setChoice((s) => { const n = { ...s }; if (v == null) delete n[lid]; else n[lid] = Number(v); return n })
            else if (c.startsWith('p')) setCell(Number(c.slice(1)), lid, { prix: v === '' || v == null ? undefined : Number(v) })
            else if (c.startsWith('d')) setCell(Number(c.slice(1)), lid, { delai: v === '' || v == null ? undefined : Number(v) })
          }} />
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          {suppliers.map((s) => {
            const complete = lignes.every((l) => price(s.fournisseur_id, l.id) != null)
            return (
              <div key={s.fournisseur_id} className="rounded-md bg-surface-2 p-3">
                <dt className="font-medium">{s.nom}</dt>
                <dd className="num text-lg font-semibold" data-testid={`total-${s.fournisseur_id}`}>{fmt(totalOf(s.fournisseur_id))}</dd>
                <dd className="text-sm text-muted">{complete ? t('rfq.complete') : t('rfq.partial')}</dd>
                {open && <button type="button" disabled={saveOffre.isPending} onClick={() => saveSupplier(s.fournisseur_id, s.nom)} className={`${btn} mt-2 text-sm`}>{t('rfq.saveOffer', { name: s.nom })}</button>}
              </div>
            )
          })}
          <div className="rounded-md bg-success-bg p-3"><dt className="font-medium text-success">{t('rfq.bestTotal')}</dt><dd className="num text-lg font-semibold text-success" data-testid="total-best">{fmt(totalBest)}</dd></div>
        </dl>
      </section>

      {open && (
        <section className="mt-6 flex flex-wrap items-end gap-4 rounded-xl border border-line bg-surface p-5">
          <Field label={t('rfq.deliveryDate')} htmlFor="rfq-del" className="w-48"><DateInput id="rfq-del" value={delivery} onChange={(e) => setDelivery(e.target.value)} className={inputCls} /></Field>
          <button type="button" disabled={commander.isPending || saveOffre.isPending} onClick={order} className={primary}>{t('rfq.order')}</button>
        </section>
      )}
      {skipped.length > 0 && <p className="mt-3 text-sm text-warning">{t('rfq.notOrdered', { list: skipped.join(', ') })}</p>}
      {bcs.length > 0 && (
        <section className="mt-6 rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-2 font-semibold">{t('rfq.createdOrders')}</h2>
          <ul className="space-y-1">{bcs.map((b) => <li key={b.id}><Link to={`/purchasing/orders/${b.id}`} className="num text-accent hover:underline">{b.numero}</Link> <span className="text-muted">{b.fournisseur}</span></li>)}</ul>
        </section>
      )}
      {open && (
        <section className="mt-8 border-t border-line pt-4">
          {!asking ? <button type="button" onClick={() => setAsking(true)} className={btn}>{t('rfq.cancel')}</button> : (
            <div className="flex flex-wrap items-center gap-3">
              <p>{t('rfq.cancelAsk')}</p>
              <button type="button" className="rounded-md bg-danger px-3 py-2 font-semibold text-bg" onClick={() => run(() => annuler.mutateAsync())}>{t('rfq.confirmCancel')}</button>
              <button type="button" className={btn} onClick={() => setAsking(false)}>{t('common.cancel')}</button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
