import { fmtDate } from '../../lib/format'

const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000

export type AllocRow = { id: number; reste: number }
export type Allocation = { amounts: Record<number, number>; advance: number; over: number }

/**
 * Spread a payment over open invoices, oldest first (rows must already be in due-date order).
 * `locked` holds amounts the user typed by hand: those rows keep them and are skipped by the auto-fill.
 * `advance` is what no invoice can absorb; `over` is how much the locked amounts exceed the payment.
 */
export function allocate(montant: number, rows: AllocRow[], locked: Record<number, number> = {}): Allocation {
  const total = Number.isFinite(montant) && montant > 0 ? r3(montant) : 0
  const amounts: Record<number, number> = {}
  let free = total
  for (const r of rows) if (locked[r.id] !== undefined) { amounts[r.id] = r3(locked[r.id]); free = r3(free - amounts[r.id]) }
  const over = free < 0 ? r3(-free) : 0
  if (free < 0) free = 0
  for (const r of rows) {
    if (locked[r.id] !== undefined) continue
    const take = Math.min(free, Math.max(0, r.reste))
    amounts[r.id] = r3(take)
    free = r3(free - take)
  }
  return { amounts, advance: free, over }
}

/** A promise date in the past that is still unpaid means the promise was broken. */
export function promiseState(date: string | null | undefined, today: string): 'none' | 'upcoming' | 'broken' {
  if (!date) return 'none'
  return date < today ? 'broken' : 'upcoming'
}

/** What can still be claimed or allocated: the balance minus cheques/bills already received and not yet cashed. */
export const available = (f: { reste: number; en_attente?: number | null }) => Math.max(0, r3(Number(f.reste) - Number(f.en_attente ?? 0)))

type Claimable = { numero: string; reste: number; en_attente?: number | null; jours_retard: number; date_echeance?: string | null }
/** The ready-made reminder of a level. Only what is overdue is claimed; with nothing overdue yet (a courtesy call) every open invoice is listed. */
export function reminderLetter(t: (key: string) => string, niveau: number, factures: Claimable[], fmt: (n: number) => string): { due: number; text: string } {
  const owed = factures.filter((f) => available(f) > 0.001)
  const late = owed.filter((f) => f.jours_retard > 0)
  const listed = late.length ? late : owed
  const due = r3(listed.reduce((a, f) => a + available(f), 0))
  const text = [
    t('receivables.mail.hello'), '', t(`receivables.mail.level${niveau}`), '',
    ...listed.map((f) => `- ${f.numero} : ${fmt(available(f))}${f.date_echeance ? ` (${t('receivables.dueDate')} ${fmtDate(f.date_echeance)})` : ''}`),
    '', `${t('receivables.totalDue')} : ${fmt(due)}`, '', t('receivables.mail.bye'),
  ].join('\n')
  return { due, text }
}

/** Who a batch reminder leaves out, and why (null = send). Level 4 (formal notice) is always sent one by one. */
export function batchSkip(row: { niveau_relance: number; derniere_relance_date?: string | null; promesse_date?: string | null }, today: string): 'notLate' | 'formal' | 'today' | 'promise' | null {
  if (row.niveau_relance < 1) return 'notLate'
  if (row.niveau_relance >= 4) return 'formal'
  if (String(row.derniere_relance_date ?? '').slice(0, 10) === today) return 'today'
  return promiseState(row.promesse_date, today) === 'upcoming' ? 'promise' : null
}

export const REMIND_AFTER_DAYS = 10
/** What to do about a late customer today: a promise not kept comes first, then a reminder never sent, one level behind, or older than ten days. */
export function nextAction(row: { niveau_relance: number; derniere_relance_niveau?: number | null; derniere_relance_date?: string | null; promesse_date?: string | null }, today: string): 'promise' | 'remind' | null {
  if (row.niveau_relance < 1) return null
  const promise = promiseState(row.promesse_date, today)
  if (promise === 'upcoming') return null
  const last = String(row.derniere_relance_date ?? '').slice(0, 10)
  if (promise === 'broken' && last <= String(row.promesse_date).slice(0, 10)) return 'promise'
  const age = last ? (Date.parse(today) - Date.parse(last)) / 86_400_000 : Infinity
  if (age >= REMIND_AFTER_DAYS) return 'remind'
  return age >= 1 && Number(row.derniere_relance_niveau ?? 0) < row.niveau_relance ? 'remind' : null
}
