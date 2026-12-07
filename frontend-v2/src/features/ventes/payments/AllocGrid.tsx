import { useT } from '../../../i18n'
import { LineGrid, type GridCol } from '../../../components/line-grid'
import { parseNumber } from '../../../components/line-grid/gridLogic'
import { money, fmtDate } from '../../../lib/format'
import { type OpenInvoice } from './paymentsApi'
import type { Amounts } from './alloc'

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
