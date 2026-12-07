import { useEffect, useMemo, useState } from 'react'
import { useT } from '../../i18n'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { QueryError } from '../../components/QueryState'
import { isoToday } from '../../lib/dates'
import { money } from '../../lib/format'
import { useAvoirPrep, useCreateAvoir, type PrepLigne } from './facturesApi'
import { DateInput } from '../../components/DateInput'

const FORM_ID = 'avoir-form'
type St = { qty?: number; price?: number; priceTouched: boolean; action: string }
type Row = PrepLigne & St

export function AvoirDrawer({ factureId, open, onOpenChange, onCreated }: { factureId: number; open: boolean; onOpenChange: (o: boolean) => void; onCreated: (numero?: string) => void }) {
  const { t, i18n } = useT()
  const prep = useAvoirPrep(factureId, open)
  const create = useCreateAvoir()
  const [st, setSt] = useState<St[]>([])
  const [motif, setMotif] = useState('')
  const [date, setDate] = useState(isoToday())
  const [amount, setAmount] = useState('')
  const [tva, setTva] = useState('')
  const [designation, setDesignation] = useState('')
  const [error, setError] = useState('')
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const lignes = useMemo(() => prep.data?.lignes ?? [], [prep.data])
  const nothing = !!prep.data && Number(prep.data.ttc_max) <= 0.0005

  useEffect(() => { setSt(lignes.map((l) => ({ qty: 0, price: Number(l.prix_unitaire_ht), priceTouched: false, action: 'AUCUN' }))) }, [prep.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const rows: Row[] = useMemo(() => lignes.map((l, i) => ({ ...l, ...(st[i] ?? { priceTouched: false, action: 'AUCUN' }) })), [lignes, st])
  const patch = (i: number, p: Partial<St>) => setSt((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const stockOptions = ['AUCUN', 'REMETTRE', 'PERTE'].map((v) => ({ value: v, label: t(`credit.stock.${v}`) }))

  const cols: GridCol<Row>[] = [
    { id: 'designation', header: t('quotes.designation'), kind: 'readonly', value: (r) => r.designation, render: (r) => <span className="text-fg">{r.designation}</span> },
    { id: 'quantite', header: t('credit.invoiced'), kind: 'readonly', align: 'right', width: 'w-24', value: (r) => r.quantite },
    { id: 'deja', header: t('credit.already'), kind: 'readonly', align: 'right', width: 'w-24', value: (r) => r.qte_retour_deja },
    { id: 'max', header: t('credit.left'), kind: 'readonly', align: 'right', width: 'w-24', value: (r) => r.qte_retour_max },
    { id: 'qty', header: t('credit.qty'), kind: 'number', align: 'right', width: 'w-28', ariaLabel: t('credit.qty'), value: (r) => r.qty },
    { id: 'price', header: t('credit.price'), kind: 'number', align: 'right', width: 'w-36', ariaLabel: t('credit.price'), value: (r) => r.price },
    { id: 'action', header: t('credit.stock'), kind: 'select', width: 'w-56', ariaLabel: t('credit.stock'), options: stockOptions, value: (r) => r.action },
  ]

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (motif.trim().length < 3) return setError(t('credit.needMotif'))
    const base = { facture_id: factureId, motif: motif.trim(), date_avoir: date || isoToday() }
    let body
    if (lignes.length > 0) {
      const chosen = rows.filter((r) => (r.qty ?? 0) > 0)
      if (chosen.length === 0) return setError(t('credit.needLine'))
      const over = chosen.find((r) => (r.qty ?? 0) > r.qte_retour_max + 0.0001)
      if (over) return setError(t('credit.overMax', { name: over.designation, max: over.qte_retour_max }))
      const bad = chosen.find((r) => r.action === 'REMETTRE' && !r.stockable)
      if (bad) return setError(t('credit.notStockable', { name: bad.designation }))
      body = { ...base, lignes: chosen.map((r) => ({ facture_ligne_id: r.id, quantite: r.qty as number, action_stock: r.action, ...(r.priceTouched && r.price != null ? { prix_unitaire_ht: r.price } : {}) })) }
    } else {
      const ht = parseNumber(amount)
      if (ht === undefined || ht <= 0) return setError(t('credit.needAmount'))
      body = { ...base, montant_ht: ht, taux_tva: parseNumber(tva) ?? 0, designation: designation.trim() || motif.trim() }
    }
    try {
      const r = await create.mutateAsync(body)
      onOpenChange(false)
      onCreated(r.numero)
    } catch (err) { setError((err as Error).message) }
  }

  return (
    <Drawer
      open={open} onOpenChange={onOpenChange} title={t('credit.title')} width="max-w-4xl"
      footer={<>
        <button type="button" onClick={() => onOpenChange(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
        <button type="submit" form={FORM_ID} disabled={create.isPending || !prep.data || nothing} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('credit.save')}</button>
      </>}
    >
      {prep.error && <QueryError error={prep.error} onRetry={() => prep.refetch()} />}
      {prep.data && (
        <form id={FORM_ID} onSubmit={submit} className="space-y-4" noValidate>
          <p className="text-muted">{t('credit.max', { amount: fmt(prep.data.ttc_max) })}</p>
          {nothing && <p className="rounded-md bg-warning-bg px-3 py-2 text-warning">{t('credit.nothing')}</p>}
          {lignes.length > 0 ? (
            <LineGrid
              fixedRows rows={rows} columns={cols} addLabel="" removeLabel="" onAdd={() => {}} onRemove={() => {}}
              isAuto={(i, c) => c === 'price' && !st[i]?.priceTouched}
              onCell={(i, c, v) => {
                if (c === 'qty') patch(i, { qty: v === '' || v == null ? undefined : Number(v) })
                else if (c === 'price') patch(i, { price: v === '' || v == null ? undefined : Number(v), priceTouched: true })
                else if (c === 'action') patch(i, { action: v == null ? 'AUCUN' : String(v) })
              }}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t('credit.amountHt')} htmlFor="av-ht"><input id="av-ht" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('credit.vatRate')} htmlFor="av-tva"><input id="av-tva" inputMode="decimal" value={tva} onChange={(e) => setTva(e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('credit.designation')} htmlFor="av-des"><input id="av-des" value={designation} onChange={(e) => setDesignation(e.target.value)} className={inputCls} /></Field>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('credit.motif')} htmlFor="av-motif" className="sm:col-span-2"><input id="av-motif" value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} /></Field>
            <Field label={t('credit.date')} htmlFor="av-date"><DateInput id="av-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
          </div>
          {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{error}</p>}
        </form>
      )}
    </Drawer>
  )
}
