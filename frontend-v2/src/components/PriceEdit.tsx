import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useT } from '../i18n'
import { ApiError, api } from '../lib/api'
import { isManager } from '../lib/priceRoles'
import { notify } from '../lib/saved'
import { shownVersion } from '../lib/version'
import { ConfirmDialog } from './ConfirmDialog'
import { Field, inputCls } from './Field'
import { parseNumber } from './line-grid/gridLogic'

type Changed = { prix: number; documents: { type: string; id: number; numero: string }[]; non_modifies: string[] }

/**
 * Pencil next to a selling price. The server carries the new price to every document of the sale (order, work order,
 * delivery note, draft invoice). An issued invoice changes only for a manager who says so, with a reason.
 */
export function PriceEdit({ url, price, label, versionKey, catalogue, issued }: {
  /** PUT route of the price, e.g. /api/commandes-client/3/lignes/8/prix */
  url: string; price: number | null | undefined; label: string
  /** Query key of the document shown, whose version the edit is made from. */
  versionKey?: QueryKey
  /** The line has a catalogue product: managers may change its catalogue price too. */
  catalogue?: boolean
  /** Number of the issued invoice being changed, when the page is that invoice. */
  issued?: string
}) {
  const { t } = useT()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [reason, setReason] = useState('')
  const [alsoCatalogue, setAlsoCatalogue] = useState(false)
  // Invoices already issued that carry this price: said by the page, or by the server's first answer.
  const [billed, setBilled] = useState<string[]>([])
  const [err, setErr] = useState('')
  const save = useMutation({
    mutationFn: (prix: number) => api<Changed>(url, {
      method: 'PUT', ifMatch: versionKey && shownVersion(qc, versionKey),
      body: { prix, ...(reason.trim() && { motif: reason.trim() }), ...(alsoCatalogue && { catalogue: true }), ...(billed.length > 0 && { emises: true }) },
    }),
    // Totals, lists, balances, margins: anything on screen may hold the old price.
    onSuccess: () => qc.invalidateQueries(),
  })
  const start = () => {
    setText(String(Number(price) || '')); setReason(''); setAlsoCatalogue(false); setBilled(issued ? [issued] : []); setErr(''); setOpen(true)
  }
  async function submit() {
    setErr('')
    const prix = parseNumber(text)
    if (prix === undefined || prix <= 0) return setErr(t('price.invalid'))
    if (billed.length > 0 && reason.trim().length < 5) return setErr(t('price.reasonNeeded'))
    try {
      const r = await save.mutateAsync(prix)
      setOpen(false)
      notify({ type: 'page', text: [t('price.done', { docs: r.documents.map((d) => d.numero).join(', ') }),
        r.non_modifies.length > 0 ? t('price.notChanged', { docs: r.non_modifies.join(', ') }) : ''].filter(Boolean).join(' ') })
    } catch (x) {
      const e = x as ApiError
      const numbers = (e.body as { detail?: { factures?: string[] } } | null)?.detail?.factures
      if (e.code === 'FACTURE_EMISE' && isManager() && numbers) setBilled(numbers)
      else setErr(e.message)
      if (e.code === 'VERSION_CONFLICT' && versionKey) void qc.invalidateQueries({ queryKey: versionKey })
    }
  }
  return (
    <>
      <button type="button" onClick={start} aria-label={t('price.edit', { label })} title={t('price.edit', { label })}
        className="ms-1 inline-grid size-7 place-items-center rounded-md align-middle text-muted hover:bg-surface-2 hover:text-accent"><Pencil size={14} aria-hidden /></button>
      <ConfirmDialog open={open} onCancel={() => setOpen(false)} onConfirm={submit} tone="primary" confirmDisabled={save.isPending}
        title={t('price.title')} message={label} confirmLabel={t(billed.length > 0 ? 'price.saveIssued' : 'common.save')}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <Field label={t('price.new')} htmlFor="price-new" hint={t('price.hint')}>
            <input id="price-new" autoFocus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} className={`${inputCls} num`} />
          </Field>
          {billed.length > 0 && <p role="status" className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{t('price.issued', { docs: billed.join(', ') })}</p>}
          <Field label={t(billed.length > 0 ? 'price.reasonRequired' : 'price.reason')} htmlFor="price-reason">
            <input id="price-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
          </Field>
          {catalogue && isManager() && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={alsoCatalogue} onChange={(e) => setAlsoCatalogue(e.target.checked)} />{t('price.catalogue')}</label>
          )}
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{err}</p>}
          <button type="submit" hidden />
        </form>
      </ConfirmDialog>
    </>
  )
}
