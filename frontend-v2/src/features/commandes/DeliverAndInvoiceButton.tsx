import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Truck } from 'lucide-react'
import { useT } from '../../i18n'
import { deliverThenInvoiceTarget, DeliverInvoiceError } from './deliverInvoice'

/** "Livrer et facturer": asks once (stock leaves), delivers, then opens the prefilled invoice form. */
export function DeliverAndInvoiceButton({ commandeId, numero, onError, className }: { commandeId: number; numero: string; onError: (message: string, blId?: number) => void; className?: string }) {
  const { t } = useT()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      const target = await deliverThenInvoiceTarget(commandeId)
      qc.invalidateQueries({ queryKey: ['bl'] }); qc.invalidateQueries({ queryKey: ['commandes'] }); qc.invalidateQueries({ queryKey: ['bl-a-facturer'] })
      navigate(target)
    } catch (e) {
      const err = e as Error
      qc.invalidateQueries({ queryKey: ['bl'] }); qc.invalidateQueries({ queryKey: ['commandes'] })
      onError(err instanceof DeliverInvoiceError && err.blNumero ? t('orders.deliverInvoiceStopped', { numero: err.blNumero, error: err.message }) : err.message, err instanceof DeliverInvoiceError ? err.blId : undefined)
    } finally { setBusy(false); setAsking(false) }
  }
  if (asking) {
    return (
      <span className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <span className="text-xs">{t('orders.deliverInvoiceAsk', { numero })}</span>
        <button type="button" disabled={busy} onClick={() => void go()} className="rounded-md bg-accent px-2 py-1 text-xs font-semibold text-on-accent disabled:opacity-60">{t('orders.deliverInvoiceConfirm')}</button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className="rounded-md border border-line px-2 py-1 text-xs">{t('common.cancel')}</button>
      </span>
    )
  }
  return (
    <button type="button" aria-label={t('orders.deliverInvoiceRow', { numero })}
      onClick={(e) => { e.stopPropagation(); setAsking(true) }} onKeyDown={(e) => e.stopPropagation()}
      className={className ?? 'inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs font-medium hover:border-accent'}>
      <Truck size={12} aria-hidden />{t('orders.deliverInvoice')}
    </button>
  )
}
