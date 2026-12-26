import { Flash } from '../../components/Flash'
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { isoToday } from '../../lib/dates'
import { money, fmtDate, fmtNum } from '../../lib/format'
import { allocate } from '../creances/receivablesLogic'
import { useCreatePaiement, useFAList, usePaiement, usePaiements, type FA, type Paiement } from './achatsApi'
import { DateInput } from '../../components/DateInput'
import { useSearchParams } from 'react-router-dom'

const METHODS = ['VIREMENT', 'CHEQUE', 'ESPECES', 'TRAITE']
const EFFETS = ['CHEQUE', 'TRAITE']
const FORM = 'spay-form'
type Line = { methode: string; montant?: number; reference: string; banque: string; echeance: string }
const newLine = (): Line => ({ methode: 'VIREMENT', reference: '', banque: '', echeance: '' })
const reste = (f: FA) => Number(f.montant_ttc) - Number(f.montant_paye ?? 0)

export function SupplierPaymentsPage() {
  const { t, i18n } = useT()
  const { data, isLoading, error, refetch } = usePaiements()
  const fas = useFAList()
  const create = useCreatePaiement()
  const [mode, setMode] = useState<'new' | 'view' | null>(() => (Number(new URLSearchParams(window.location.search).get('supplier')) ? 'new' : null))
  const [viewId, setViewId] = useState<number | null>(null)
  const detail = usePaiement(mode === 'view' ? viewId : null)
  // "Pay this invoice" arrives with the supplier chosen and the new payment open.
  const [params] = useSearchParams()
  const preset = Number(params.get('supplier')) || null
  const [supplier, setSupplier] = useState<number | null>(preset)
  const [date, setDate] = useState(isoToday())
  const [lines, setLines] = useState<Line[]>([newLine()])
  const [locked, setLocked] = useState<Record<number, number>>({})
  const [rs, setRs] = useState<Record<number, boolean>>({})
  const [notes, setNotes] = useState('')
  const [cashAsk, setCashAsk] = useState(false)
  const [cashOk, setCashOk] = useState(false)
  const [error2, setError2] = useState('')
  const [msg, setMsg] = useState('')
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const methodLabel = (m: string) => t(`spay.method.${m}`)

  const open = useMemo(() => (fas.data ?? []).filter((f) => f.statut !== 'PAYEE' && f.statut !== 'ANNULEE' && reste(f) > 0.001), [fas.data])
  const supplierOptions = useMemo(() => {
    const m = new Map<number, { name: string; n: number }>()
    for (const f of open) if (f.fournisseur_id != null) m.set(f.fournisseur_id, { name: f.fournisseur ?? `#${f.fournisseur_id}`, n: (m.get(f.fournisseur_id)?.n ?? 0) + 1 })
    return [...m.entries()].map(([id, v]) => ({ value: id, label: v.name, hint: `${v.n}` }))
  }, [open])
  const invoices = useMemo(() => open.filter((f) => f.fournisseur_id === supplier).sort((a, b) => (a.date_echeance ?? '9999').localeCompare(b.date_echeance ?? '9999') || a.id - b.id), [open, supplier])
  // Withholding (RS) on an invoice: what the supplier is paid on it is its balance less the RS.
  const rsOn = (f: FA) => !!f.retenue_suggeree && (rs[f.id] ?? f.retenue_suggeree.coche)
  const rsAmount = (f: FA) => (rsOn(f) ? Number(f.retenue_suggeree?.montant ?? 0) : 0)
  const due = (f: FA) => Math.round((reste(f) - rsAmount(f)) * 1000) / 1000
  const rsInvoices = invoices.filter((f) => f.retenue_suggeree)
  const total = Math.round(lines.reduce((s, l) => s + (l.montant ?? 0), 0) * 1000) / 1000
  const alloc = useMemo(() => allocate(total, invoices.map((f) => ({ id: f.id, reste: due(f) })), locked),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [total, invoices, locked, rs])

  const statusLabel = (v: string | number) => t(`status.pay.${v}`, { defaultValue: String(v) })
  // "VIREMENT 1455.449 + RETENUE 14.691" → "Virement 1 455,449 + Retenue à la source 14,691" (screen and CSV)
  const meansLabel = (m: string | null | undefined) => (m ?? '').split(' + ').filter(Boolean).map((part) => {
    const [code, amount] = part.split(' ')
    return `${methodLabel(code)} ${amount != null && Number.isFinite(Number(amount)) ? fmtNum(amount) : amount ?? ''}`.trim()
  }).join(' + ')
  const columns: Col<Paiement>[] = [
    { id: 'numero', header: t('spay.number'), accessor: (p) => p.numero, cell: (p) => <span className="num font-medium">{p.numero}</span> },
    { id: 'fournisseur', header: t('spay.supplier'), accessor: (p) => p.fournisseur_nom },
    { id: 'date', header: t('spay.date'), accessor: (p) => p.date_paiement },
    { id: 'total', header: t('spay.total'), numeric: true, accessor: (p) => Number(p.montant_total), cell: (p) => fmt(p.montant_total) },
    { id: 'moyens', header: t('spay.means'), accessor: (p) => meansLabel(p.moyens) },
    { id: 'factures', header: t('spay.invoices'), accessor: (p) => p.factures },
    { id: 'dispo', header: t('spay.available'), numeric: true, accessor: (p) => Number(p.disponible ?? 0), cell: (p) => (Number(p.disponible) > 0.001 ? fmt(p.disponible) : '—') },
    { id: 'statut', header: t('spay.status'), accessor: (p) => statusLabel(p.statut) },
  ]
  const lineCols: GridCol<Line>[] = [
    { id: 'methode', header: t('spay.method'), kind: 'select', width: 'w-40', ariaLabel: t('spay.method'), options: METHODS.map((m) => ({ value: m, label: methodLabel(m) })), value: (l) => l.methode },
    { id: 'montant', header: t('spay.amount'), kind: 'number', align: 'right', width: 'w-32', ariaLabel: t('spay.amount'), value: (l) => l.montant },
    { id: 'reference', header: t('spay.reference'), kind: 'text', ariaLabel: t('spay.reference'), value: (l) => l.reference },
    { id: 'banque', header: t('spay.bank'), kind: 'text', width: 'w-36', ariaLabel: t('spay.bank'), value: (l) => l.banque },
    { id: 'echeance', header: t('spay.dueDate'), kind: 'date', width: 'w-40', ariaLabel: t('spay.dueDate'), value: (l) => l.echeance },
  ]
  const allocCols: GridCol<FA>[] = [
    { id: 'numero', header: t('spay.invoice'), kind: 'readonly', value: (f) => f.numero, render: (f) => <span className="num font-medium text-fg">{f.fa_numero ?? f.numero}</span> },
    { id: 'due', header: t('spay.invoiceDue'), kind: 'readonly', width: 'w-32', value: (f) => f.date_echeance, render: (f) => <span className="num text-fg">{fmtDate(f.date_echeance) || '—'}</span> },
    { id: 'reste', header: t('spay.balance'), kind: 'readonly', align: 'right', width: 'w-36', value: (f) => due(f), render: (f) => fmt(due(f)) },
    { id: 'aff', header: t('spay.allocated'), kind: 'number', align: 'right', width: 'w-36', ariaLabel: t('spay.allocated'), value: (f) => alloc.amounts[f.id] ?? 0 },
  ]

  const reset = () => { setSupplier(null); setDate(isoToday()); setLines([newLine()]); setLocked({}); setRs({}); setNotes(''); setCashAsk(false); setCashOk(false); setError2('') }
  const openNew = () => { reset(); setMsg(''); setMode('new') }
  const setLine = (i: number, k: keyof Line, v: unknown) => { setLocked({}); setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l))) }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError2('')
    if (supplier == null) return setError2(t('spay.needSupplier'))
    const valid = lines.filter((l) => (l.montant ?? 0) > 0)
    // Withheld when the invoice is paid here, or when the box was ticked by hand: a box ticked by default on an invoice
    // that receives nothing withholds nothing.
    const withheld = invoices.filter((f) => rsOn(f) && ((alloc.amounts[f.id] ?? 0) > 0 || rs[f.id] === true))
    if (valid.length === 0 && withheld.length === 0) return setError2(t('spay.needAmount'))
    const noRef = valid.find((l) => EFFETS.includes(l.methode) && !l.reference.trim())
    if (noRef) return setError2(t('spay.needRef', { method: methodLabel(noRef.methode).toLowerCase() }))
    const bad = invoices.find((f) => (alloc.amounts[f.id] ?? 0) > due(f) + 0.001)
    if (bad) return setError2(t('spay.overBalance', { numero: bad.fa_numero ?? bad.numero }))
    if (alloc.over > 0.001) return setError2(t('spay.overAllocated', { amount: fmt(alloc.over) }))
    try {
      await create.mutateAsync({
        fournisseur_id: supplier, date_paiement: date || isoToday(), notes: notes.trim() || null, auto: false, ...(cashOk ? { confirmer_especes: true } : {}),
        lignes: [
          ...valid.map((l) => ({ methode: l.methode, montant: l.montant as number, ...(l.reference.trim() ? { reference: l.reference.trim() } : {}), ...(l.banque.trim() ? { banque: l.banque.trim() } : {}), ...(l.echeance.trim() ? { date_echeance: l.echeance.trim() } : {}) })),
          ...withheld.map((f) => ({ methode: 'RETENUE', fa_id: f.id, montant: rsAmount(f) })),
        ],
        // what this payment settles on each invoice: the money allocated plus its withholding
        affectations: invoices.filter((f) => (alloc.amounts[f.id] ?? 0) > 0).map((f) => ({ fa_id: f.id, montant: Math.round((alloc.amounts[f.id] + rsAmount(f)) * 1000) / 1000 })),
      })
      setMode(null); setMsg(t('spay.recorded'))
    } catch (x) {
      const m = (x as Error).message
      setError2(m)
      if (/esp[eè]ces/i.test(m)) setCashAsk(true)
    }
  }

  return (
    <div>
      <PageHeader title={t('nav.i.supplierPayments')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('spay.new')}</button>} />
      <Flash text={msg} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="paiements-fournisseurs" empty={{ text: t('empty.supplierPayments'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.supplierPayments')}</button> }} rows={data ?? []} columns={columns} getRowId={(p) => p.id} loading={isLoading} onRowClick={(p) => { setViewId(p.id); setMode('view') }} exportName="reglements-fournisseurs"
          facets={[{ id: 'fournisseur', label: t('spay.supplier'), accessor: (p) => p.fournisseur_nom }, { id: 'statut', label: t('spay.filterStatus'), accessor: (p) => p.statut, format: statusLabel }]} />
      )}
      <Drawer open={mode != null} onOpenChange={(o) => { if (!o) setMode(null) }} title={mode === 'view' ? t('spay.detail') : t('spay.new')} width="max-w-4xl"
        footer={mode === 'new' ? <><button type="button" onClick={() => setMode(null)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('spay.save')}</button></> : undefined}>
        {mode === 'new' && (
          <form id={FORM} onSubmit={submit} className="space-y-5" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('spay.pickSupplier')} htmlFor="sp-sup"><SmartSelect id="sp-sup" options={supplierOptions} loading={fas.isLoading} value={supplier} clearable onChange={(v) => { setSupplier(v === null ? null : Number(v)); setLocked({}) }} /></Field>
              <Field label={t('spay.date')} htmlFor="sp-date"><DateInput id="sp-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            </div>
            <section>
              <h3 className="mb-2 font-semibold">{t('spay.lines')}</h3>
              <LineGrid rows={lines} columns={lineCols} minWidth="min-w-[640px]" addLabel={t('spay.addLine')} removeLabel={t('spay.removeLine')} onAdd={() => setLines((ls) => [...ls, newLine()])} onRemove={(i) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))}
                onCell={(i, c, v) => setLine(i, c as keyof Line, c === 'montant' ? (v === '' || v == null ? undefined : Number(v)) : (v ?? ''))} />
            </section>
            {supplier !== null && rsInvoices.length > 0 && (
              <section>
                <h3 className="mb-2 font-semibold">{t('spay.withholding')}</h3>
                <ul className="space-y-1.5 text-sm">
                  {rsInvoices.map((f) => {
                    const r = f.retenue_suggeree!
                    return (
                      <li key={f.id}>
                        <label className="flex flex-wrap items-center gap-2">
                          <input type="checkbox" checked={rsOn(f)} onChange={(e) => { setLocked({}); setRs((m) => ({ ...m, [f.id]: e.target.checked })) }} />
                          <span>{t('spay.withholdingLine', { numero: f.fa_numero ?? f.numero, libelle: r.libelle, taux: r.taux, base: fmt(r.base) })}</span>
                          <span className="num font-medium">{fmt(r.montant)}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
                <p className="mt-1 text-xs text-muted">{t('spay.withholdingHint')}</p>
              </section>
            )}
            {supplier !== null && (
              <section>
                <h3 className="mb-2 font-semibold">{t('spay.allocation')}</h3>
                {invoices.length === 0 ? <p className="text-muted">{t('spay.noOpen')}</p> : (
                  <>
                    <LineGrid fixedRows rows={invoices} columns={allocCols} minWidth="min-w-[480px]" addLabel="" removeLabel="" onAdd={() => {}} onRemove={() => {}} isAuto={(i, c) => c === 'aff' && locked[invoices[i].id] === undefined && total > 0}
                      onCell={(i, _c, v) => setLocked((l) => ({ ...l, [invoices[i].id]: v === undefined || v === null || v === '' ? 0 : Number(v) }))} />
                    <p className="mt-2 text-sm text-muted">{t('spay.allocatedAuto')}</p>
                    {alloc.advance > 0.001 && <p className="mt-1 font-medium text-warning">{t('spay.advance', { amount: fmt(alloc.advance) })}</p>}
                  </>
                )}
              </section>
            )}
            <Field label={t('spay.notes')} htmlFor="sp-notes"><input id="sp-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
            {cashAsk && <label className="flex items-center gap-2"><input type="checkbox" checked={cashOk} onChange={(e) => setCashOk(e.target.checked)} />{t('spay.cashConfirm')}</label>}
            {error2 && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{error2}</p>}
          </form>
        )}
        {mode === 'view' && detail.data && (
          <div className="space-y-5">
            <p className="text-muted">{detail.data.fournisseur_nom} · <span className="num">{fmtDate(detail.data.date_paiement)}</span> · <span className="num font-semibold text-fg">{fmt(detail.data.montant_total)}</span></p>
            <section><h3 className="mb-2 font-semibold">{t('spay.means')}</h3><ul className="divide-y divide-line text-sm">{detail.data.lignes.map((l) => <li key={l.id} className="flex flex-wrap justify-between gap-3 py-1.5"><span>{methodLabel(l.methode)}</span><span className="num text-muted">{l.reference}</span><span className="num">{fmt(l.montant)}</span></li>)}</ul></section>
            <section><h3 className="mb-2 font-semibold">{t('spay.invoices')}</h3><ul className="divide-y divide-line text-sm">{detail.data.affectations.map((a) => <li key={a.id} className="flex justify-between py-1.5"><span className="num">{a.fa_numero}</span><span className="num">{fmt(a.montant)}</span></li>)}</ul></section>
          </div>
        )}
      </Drawer>
    </div>
  )
}
