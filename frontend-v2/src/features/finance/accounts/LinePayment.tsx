import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { api } from '../../../lib/api'
import { useClients } from '../../../lib/queries'
import { AllocGrid } from '../../ventes/payments/AllocGrid'
import { allocBody, allocTotal, spread, type Amounts } from '../../ventes/payments/alloc'
import { r3, refreshPayments, useOpenInvoices } from '../../ventes/payments/paymentsApi'
import { ACCT, tnd, type LigneReleve } from './api'

export type Pistes = {
  clients: { client_id: number; nom: string; motif: 'NUMERO' | 'NOM' | 'MONTANT'; score: number; factures: number[] }[]
  en_attente: { numero: string; methode: string; reference?: string | null; client?: string | null }[]
}

/** A credit on the bank statement recorded as a customer's transfer: customer and invoices proposed, the user confirms. */
export function LinePayment({ line, onDone }: { line: LigneReleve; onDone: (msg: string) => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const amount = Number(line.montant)
  const { data: clients = [] } = useClients()
  const { data: pistes } = useQuery({ queryKey: [ACCT, 'pistes', line.id], queryFn: () => api<Pistes>(`/api/tresorerie/releve-lignes/${line.id}/pistes`), retry: false })
  const [picked, setPicked] = useState<number | null | undefined>(undefined)   // undefined: not touched, the proposal applies
  const [typed, setTyped] = useState<{ client: number; amounts: Amounts } | null>(null)
  const [reference, setReference] = useState('')
  // Proposed only when one customer clearly stands out.
  const [best, second] = pistes?.clients ?? []
  const proposed = best && (!second || best.score > second.score) ? best : undefined
  const client = picked === undefined ? proposed?.client_id ?? null : picked
  const open = useOpenInvoices(client)
  const invoices = useMemo(() => open.data?.factures ?? [], [open.data])
  const named = pistes?.clients.find((c) => c.client_id === client)?.factures
  const amounts = typed && typed.client === client ? typed.amounts : spread(invoices, amount, named)
  const total = allocTotal(amounts)
  const advance = r3(amount - total)
  const save = useMutation({
    mutationFn: () => api<{ numero: string }>(`/api/tresorerie/releve-lignes/${line.id}/encaisser`, { method: 'POST', body: { client_id: client, affectations: allocBody(invoices, amounts), ...(reference.trim() ? { reference: reference.trim() } : {}) } }),
    onSuccess: (r) => { refreshPayments(qc); onDone(t('acct.rc.pay.done', { numero: r.numero })) },
  })
  return (
    <div className="space-y-3">
      {pistes?.en_attente.map((e) => <p key={e.numero} className="rounded-md bg-warning-bg px-3 py-2 text-warning">{t('acct.rc.pay.pending', { numero: e.reference || e.numero, client: e.client ?? '—' })}</p>)}
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-64 flex-1">
          <Field label={t('acct.rc.pay.client')} htmlFor="acct-rc-client" hint={client !== null && client === proposed?.client_id ? t(`acct.rc.pay.why.${proposed.motif}`) : undefined}>
            <SmartSelect id="acct-rc-client" clearable options={clients.map((c) => ({ value: c.id, label: c.nom }))} value={client} onChange={(v) => setPicked(v === null ? null : Number(v))} />
          </Field>
        </div>
        <div className="w-56"><Field label={t('acct.rc.pay.reference')} htmlFor="acct-rc-ref"><input id="acct-rc-ref" value={reference} onChange={(e) => setReference(e.target.value)} className={inputCls} /></Field></div>
      </div>
      {client !== null && !open.isLoading && (invoices.length > 0
        ? <AllocGrid invoices={invoices} amounts={amounts} onChange={(a) => setTyped({ client, amounts: a })} />
        : <p className="text-muted">{t('acct.rc.pay.noInvoice')}</p>)}
      {client !== null && advance > 0.0005 && !open.isLoading && <p className="text-sm text-muted">{t('acct.rc.pay.advance', { amount: tnd(advance, i18n.language) })}</p>}
      {advance < -0.0005 && <p role="alert" className="text-sm text-danger">{t('acct.rc.pay.tooMuch', { amount: tnd(-advance, i18n.language) })}</p>}
      {save.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{save.error.message}</p>}
      <button type="button" disabled={client === null || !open.data || advance < -0.0005 || save.isPending} onClick={() => save.mutate()}
        className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{save.isPending ? t('common.saving') : t('acct.rc.pay.save')}</button>
    </div>
  )
}
