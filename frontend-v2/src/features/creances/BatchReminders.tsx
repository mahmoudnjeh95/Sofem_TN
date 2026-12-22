import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { useConfirm } from '../../components/confirmContext'
import { api } from '../../lib/api'
import { money } from '../../lib/format'
import { isoToday } from '../../lib/dates'
import { useEmailReminder, type ClientCreances, type CreanceRow } from './creancesApi'
import { batchSkip, reminderLetter } from './receivablesLogic'

type Ready = { row: CreanceRow; to: string; text: string; subject: string }

/** E-mails the ready letter of each ticked customer at their level, after showing who gets one and who is left out. */
export function BatchReminders({ rows, onDone }: { rows: CreanceRow[]; onDone: () => void }) {
  const { t, i18n } = useT()
  const ask = useConfirm()
  const mail = useEmailReminder()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: string; problems: string[] } | null>(null)
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)

  async function run() {
    setBusy(true); setResult(null)
    const ready: Ready[] = []
    const left: string[] = []
    const leave = (row: CreanceRow, why: string) => left.push(`${row.client_nom} : ${why}`)
    for (const row of rows) {
      const skip = batchSkip(row, isoToday())
      if (skip) { leave(row, t(`receivables.batch.${skip}`)); continue }
      try {
        const c = await qc.fetchQuery({ queryKey: ['creances', 'client', row.client_id], queryFn: () => api<ClientCreances>(`/api/creances/client/${row.client_id}`), staleTime: 0 })
        const { due, text } = reminderLetter(t, row.niveau_relance, c.factures, fmt)
        const to = c.client.email?.trim()
        if (!to) leave(row, t('receivables.batch.noAddress'))
        else if (due <= 0) leave(row, t('receivables.batch.covered'))
        else ready.push({ row, to, text, subject: t('receivables.mail.subject', { n: row.niveau_relance }) })
      } catch (e) { leave(row, (e as Error).message) }
    }
    let sent = 0
    const failed: string[] = []
    const names = ready.map((r) => `${r.row.client_nom} (${t('receivables.levelN', { n: r.row.niveau_relance })})`).join(', ')
    const go = ready.length > 0 && await ask({ message: [t('receivables.batch.confirm', { n: ready.length, names }), left.length ? t('receivables.batch.leftOut', { list: left.join(' ; ') }) : ''].filter(Boolean).join(' ') })
    if (go) {
      for (const r of ready) {
        try {
          await mail.mutateAsync({ client_id: r.row.client_id, niveau: r.row.niveau_relance, to: r.to, subject: r.subject, message: r.text, montant_du: Number(r.row.total_du) })
          sent++
        } catch (e) { failed.push(`${r.row.client_nom} : ${(e as Error).message}`) }
      }
    }
    setBusy(false)
    if (ready.length && !go) return
    setResult({ ok: t('receivables.batch.sent', { n: sent }), problems: [...failed, ...left] })
    if (go) onDone()
  }

  return (
    <div className="mb-3 space-y-2">
      {rows.length > 0 && <button type="button" onClick={run} disabled={busy} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{busy ? t('common.loading') : t('receivables.batch.send', { n: rows.length })}</button>}
      {result && (
        <div role="status" className="rounded-md border border-line bg-surface px-4 py-3">
          <p className="font-medium">{result.ok}</p>
          {result.problems.length > 0 && <ul className="mt-1 text-sm text-muted">{result.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}
    </div>
  )
}
