import { useState } from 'react'
import { Mail, Send } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { api } from '../../lib/api'
import { isoToday } from '../../lib/dates'
import { money } from '../../lib/format'
import { useClients } from '../../lib/queries'
import { runBulkRows } from '../devis/rowSelect'
import { refreshFactures, type Facture } from './facturesApi'

const ISSUED = ['ENVOYEE', 'EN_REGLEMENT', 'PARTIELLE', 'PAYEE']
const cls = 'inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 font-medium hover:border-accent disabled:opacity-60'

/** Ticked invoices: issue the drafts (each gets its final number), and e-mail them to their customers. */
export function BulkIssue({ picked, onDone }: { picked: Facture[]; onDone: (note: { kind: 'ok' | 'err'; text: string }) => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const clients = useClients()
  const [asking, setAsking] = useState<'issue' | 'mail' | null>(null)
  const [mailToo, setMailToo] = useState(false)
  const [today, setToday] = useState(false)
  const [busy, setBusy] = useState(false)
  // Numbers follow the dates: the oldest draft first.
  const drafts = picked.filter((f) => f.statut === 'BROUILLON').sort((a, b) => String(a.date_facture).localeCompare(String(b.date_facture)) || a.id - b.id)
  const issued = picked.filter((f) => ISSUED.includes(f.statut))
  const mail = async (f: Facture) => {
    const to = clients.data?.find((c) => c.id === f.client_id)?.email?.trim()
    if (!to) throw new Error(t('bulk.noEmail', { name: f.client_name ?? '' }))
    await api(`/api/factures/${f.id}/email`, { method: 'POST', body: { to } })
  }
  async function run(kind: 'issue' | 'mail') {
    setAsking(null); setBusy(true)
    const rows = kind === 'issue' ? drafts : issued
    const number = new Map(rows.map((f) => [f.id, f.numero]))   // drafts: replaced by the final number once issued
    // One sentence per reason, with every invoice it concerns (e.g. the mail server is not set up).
    const refused = (list: { id: number; message: string }[], key: string) => [...new Set(list.map((e) => e.message))].map((error) =>
      t(key, { error, numero: list.filter((e) => e.message === error).map((e) => `${number.get(e.id)} (${rows.find((x) => x.id === e.id)?.client_name ?? ''})`).join(', ') }))
    const parts: string[] = []; const refusals: string[] = []
    let toMail = rows
    if (kind === 'issue') {
      const r = await runBulkRows(rows.map((f) => f.id), async (id) => {
        const x = await api<{ numero?: string }>(`/api/factures/${id}/statut`, { method: 'PUT', body: { statut: 'ENVOYEE', ...(today ? { date_facture: isoToday() } : {}) } })
        if (x?.numero) number.set(id, x.numero)
      })
      const bad = new Set(r.errors.map((e) => e.id))
      toMail = mailToo ? rows.filter((f) => !bad.has(f.id)) : []
      refusals.push(...refused(r.errors, 'bulk.rowRefused')); if (r.ok) parts.push(t('bulk.issueDone', { n: r.ok }))
    }
    if (toMail.length) {
      const r = await runBulkRows(toMail.map((f) => f.id), (id) => mail(toMail.find((f) => f.id === id)!))
      refusals.push(...refused(r.errors, 'bulk.mailRefused')); if (r.ok) parts.push(t('bulk.mailDone', { n: r.ok }))
    }
    refreshFactures(qc); setBusy(false)
    onDone({ kind: refusals.length ? 'err' : 'ok', text: [parts.join(' '), refusals.join(' ; ')].filter(Boolean).join(' ') })
  }
  const total = money(drafts.reduce((a, f) => a + Number(f.montant_ttc), 0), 'TND', i18n.language)
  return (
    <>
      <button type="button" disabled={!drafts.length || busy} onClick={() => { setMailToo(false); setToday(false); setAsking('issue') }} className={cls}><Send size={14} aria-hidden />{t('bulk.issue', { n: drafts.length })}</button>
      <button type="button" disabled={!issued.length || busy} onClick={() => setAsking('mail')} className={cls}><Mail size={14} aria-hidden />{t('bulk.mail', { n: issued.length })}</button>
      <ConfirmDialog open={asking === 'issue'} tone="primary" title={t('bulk.issue', { n: drafts.length })} message={t('bulk.issueAsk', { n: drafts.length, total })} confirmLabel={t('bulk.issueOk')} onCancel={() => setAsking(null)} onConfirm={() => void run('issue')}>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={today} onChange={(e) => setToday(e.target.checked)} />{t('bulk.issueToday')}</label>
        <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={mailToo} onChange={(e) => setMailToo(e.target.checked)} />{t('bulk.issueMail')}</label>
      </ConfirmDialog>
      <ConfirmDialog open={asking === 'mail'} tone="primary" title={t('bulk.mail', { n: issued.length })} message={t('bulk.mailAsk', { n: issued.length })} confirmLabel={t('bulk.mailOk')} onCancel={() => setAsking(null)} onConfirm={() => void run('mail')} />
    </>
  )
}
