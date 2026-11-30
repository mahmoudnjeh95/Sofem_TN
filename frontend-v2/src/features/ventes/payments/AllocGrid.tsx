import { useT } from '../../../i18n'
import { LineGrid, type GridCol } from '../../../components/line-grid'
import { parseNumber } from '../../../components/line-grid/gridLogic'
import { money, fmtDate } from '../../../lib/format'
import { r3, type OpenInvoice } from './paymentsApi'

export type Amounts = Record<number, number | undefined>

/** Allocation of a payment over a client's open invoices (fixed rows, one editable amount per invoice). */
export function AllocGrid({ invoices, amounts, onChange }: { invoices: OpenInvoice[]; amounts: Amounts; onChange: (a: Amounts) => void }) {
  const { t, i18n } = useT()
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const cols: GridCol<OpenInvoice>[] = [
    { id: 'numero', header: t('venc.invoice'), kind: 'readonly', value: (f) => f.numero },
    { id: 'echeance', header: t('venc.dueDate'), kind: 'readonly', width: 'w-32', value: (f) => (f.date_echeance ?? '').slice(0, 10), render: (f) => fmtDate(f.date_echeance) },
    { id: 'reste', header: t('venc.rest'), kind: 'readonly', align: 'right', width: 'w-36', value: (f) => f.reste, render: (f) => <span className="num">{fmt(Number(f.reste))}</span> },
    { id: 'alloc', header: t('venc.allocated'), kind: 'number', align: 'right', width: 'w-40', ariaLabel: t('venc.allocated'), value: (f) => amounts[f.id] },
  ]
  return (
    <LineGrid rows={invoices} columns={cols} fixedRows minWidth="min-w-[560px]" addLabel="" removeLabel="" onAdd={() => {}} onRemove={() => {}}
      onCell={(i, _c, v) => {
        const n = typeof v === 'number' ? v : typeof v === 'string' ? parseNumber(v) : undefined
        onChange({ ...amounts, [invoices[i].id]: n })
      }} />
  )
}

export const allocBody = (invoices: OpenInvoice[], amounts: Amounts) =>
  invoices.filter((f) => (amounts[f.id] ?? 0) > 0).map((f) => ({ facture_id: f.id, montant_affecte: r3(amounts[f.id] as number) }))
export const allocTotal = (amounts: Amounts) => r3(Object.values(amounts).reduce<number>((s, v) => s + (v ?? 0), 0))
