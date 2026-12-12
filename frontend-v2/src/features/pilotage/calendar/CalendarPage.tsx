import { useState } from 'react'
import { usePhone } from '../../../lib/useMediaQuery'
import { capFirst } from '../../../lib/format'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useAuth } from '../../../auth/authContext'
import { PageHeader } from '../../../components/PageHeader'
import { StatusBadge } from '../../../components/StatusBadge'
import { useT } from '../../../i18n'
import { EventDrawer } from './EventDrawer'
import { groupByDay, isoDate, monthWeeks, shiftMonth, CAL_TYPES, type CalEvent, type CalType } from './calendarLogic'
import { dayTitle, localeOf, monthTitle, weekdayNames } from './format'
import { useCalendarEvents } from './useCalendarEvents'

type View = 'month' | 'agenda'

/** Border and text tone per type (theme tokens only). */
const TONE: Record<CalType, string> = {
  of: 'border-accent bg-accent-bg text-accent',
  da: 'border-warning bg-warning-bg text-warning',
  bc: 'border-info bg-info-bg text-info',
  br: 'border-success bg-success-bg text-success',
  qc: 'border-muted bg-surface-3 text-fg',
  maint: 'border-danger bg-danger-bg text-danger',
  slot: 'border-accent bg-surface-3 text-fg',
}

/** Shown by default; quality and maintenance are opt-in, as in the old calendar. */
const DEFAULT_ON: Record<CalType, boolean> = { of: true, da: true, bc: true, br: true, qc: false, maint: false, slot: true }

/** Calendar of deadlines and events: a month grid or a month agenda, filtered by type. */
export function CalendarPage({ now }: { now?: Date }) {
  const { t, i18n } = useT()
  const role = (useAuth().session?.role ?? '').toUpperCase()
  const locale = localeOf(i18n.language)
  const [openedAt] = useState(() => new Date())
  const today = now ?? openedAt
  const todayIso = isoDate(today)

  const [cursor, setCursor] = useState(() => ({ year: today.getFullYear(), month: today.getMonth() }))
  // Phones open on the agenda: a 7-column month grid does not fit a phone screen. The user's own choice wins.
  const phone = usePhone()
  const [chosenView, setView] = useState<View | null>(null)
  const view: View = chosenView ?? (phone ? 'agenda' : 'month')
  const [enabled, setEnabled] = useState<Record<CalType, boolean>>(DEFAULT_ON)
  const [selected, setSelected] = useState<CalEvent | null>(null)

  const { events, states, retry } = useCalendarEvents(role)
  const shown = events.filter((e) => enabled[e.type])
  const byDay = groupByDay(shown)
  const weeks = monthWeeks(cursor.year, cursor.month, todayIso)
  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}-`
  const agendaDays = [...byDay.keys()].filter((d) => d.startsWith(monthPrefix)).sort()

  const label = (type: CalType) => t(`cal.type.${type}`)
  const blocked = (type: CalType) => states[type] === 'restricted' || states[type] === 'forbidden'
  const restricted = CAL_TYPES.filter((type) => states[type] === 'restricted')
  const failing = CAL_TYPES.filter((type) => states[type] === 'forbidden' || states[type] === 'error')
  const anyForbidden = failing.some((type) => states[type] === 'forbidden')
  const anyError = failing.some((type) => states[type] === 'error')
  const loading = CAL_TYPES.some((type) => enabled[type] && states[type] === 'loading')

  const move = (delta: number) => setCursor((c) => shiftMonth(c.year, c.month, delta))
  const toggle = (type: CalType) => setEnabled((e) => ({ ...e, [type]: !e[type] }))

  return (
    <div>
      <PageHeader title={t('cal.title')} subtitle={t('cal.subtitle')} />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-label={t('cal.prev')} onClick={() => move(-1)} className="rounded-md border border-line p-2 hover:bg-surface-3"><ChevronLeft size={18} aria-hidden /></button>
          <h2 className="min-w-36 text-center text-xl font-semibold sm:min-w-44">{capFirst(monthTitle(cursor.year, cursor.month, locale))}</h2>
          <button type="button" aria-label={t('cal.next')} onClick={() => move(1)} className="rounded-md border border-line p-2 hover:bg-surface-3"><ChevronRight size={18} aria-hidden /></button>
          <button type="button" onClick={() => setCursor({ year: today.getFullYear(), month: today.getMonth() })} className="rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-accent sm:ms-2">{t('cal.today')}</button>
        </div>
        <div className="flex gap-1 rounded-md border border-line p-0.5">
          {(['month', 'agenda'] as View[]).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
              className={`rounded px-3 py-1 text-sm font-medium ${view === v ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}>
              {t(v === 'month' ? 'cal.viewMonth' : 'cal.viewAgenda')}
            </button>
          ))}
        </div>
      </div>

      <div role="group" aria-label={t('cal.filters')} className="mb-4 flex flex-wrap gap-2">
        {CAL_TYPES.map((type) => {
          const on = enabled[type] && !blocked(type)
          return (
            <button key={type} type="button" aria-pressed={enabled[type]} disabled={blocked(type)} onClick={() => toggle(type)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm disabled:opacity-50 ${enabled[type] ? TONE[type] : 'border-line text-muted hover:text-fg'}`}>
              <span aria-hidden className={`size-2 rounded-full ${on ? 'bg-current' : 'bg-line'}`} />
              {label(type)}
            </button>
          )
        })}
      </div>

      {restricted.length > 0 && <p className="mb-3 text-sm text-muted">{t('cal.restricted', { types: restricted.map(label).join(', ') })}</p>}
      {failing.length > 0 && (
        <div role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">
          <p>{t('cal.partial', { types: failing.map(label).join(', ') })}</p>
          {anyForbidden && <p className="text-sm">{t('cal.forbiddenNote')}</p>}
          {anyError && <button type="button" onClick={retry} className="mt-2 rounded-md border border-danger px-3 py-1 text-sm font-medium hover:bg-surface">{t('cal.retry')}</button>}
        </div>
      )}
      {loading && <p role="status" className="mb-3 text-sm text-muted">{t('cal.loading')}</p>}

      {view === 'month' ? (
        <div aria-label={t('cal.grid')} className="overflow-x-auto">
          <div className="grid min-w-[52rem] grid-cols-7 gap-px rounded-lg border border-line bg-line text-sm">
            {weekdayNames(locale).map((name) => (
              <div key={name} className="bg-surface-2 px-2 py-1.5 text-center text-xs font-semibold uppercase tracking-wide text-muted">{name}</div>
            ))}
            {weeks.flat().map((cell) => {
              const dayEvents = cell.inMonth ? byDay.get(cell.date) ?? [] : []
              return (
                <div key={cell.date} data-testid={cell.inMonth ? `day-${cell.date}` : undefined}
                  className={`flex min-h-28 flex-col gap-1 p-1.5 ${cell.inMonth ? 'bg-surface' : 'bg-surface-2 text-muted opacity-60'} ${cell.isWeekend && cell.inMonth ? 'bg-surface-2' : ''}`}>
                  <span className={`text-xs font-medium num ${cell.isToday ? 'inline-flex size-6 items-center justify-center rounded-full bg-accent font-bold text-on-accent' : ''}`}>{cell.day}</span>
                  {dayEvents.map((ev) => (
                    <EventChip key={ev.key} ev={ev} onOpen={() => setSelected(ev)} />
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {agendaDays.length === 0 && <p className="py-10 text-center text-muted">{t('cal.emptyMonth')}</p>}
          {agendaDays.map((day) => (
            <section key={day} className="rounded-lg border border-line bg-surface">
              <h3 className="border-b border-line px-4 py-2 text-sm font-semibold">{capFirst(dayTitle(day, locale))}</h3>
              <ul>
                {byDay.get(day)!.map((ev) => (
                  <li key={ev.key} className="border-t border-line first:border-t-0">
                    <button type="button" aria-label={`${t(`cal.one.${ev.type}`)} ${ev.number}`} onClick={() => setSelected(ev)}
                      className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-start hover:bg-surface-2">
                      <span className="num shrink-0 text-muted sm:w-32">{ev.time ? (ev.endTime ? `${ev.time} → ${ev.endTime}` : ev.time) : t('cal.allDay')}</span>
                      <span className={`rounded border-s-2 px-1.5 text-xs font-semibold ${TONE[ev.type]}`}>{t(`cal.short.${ev.type}`)}</span>
                      <span className="num font-medium">{ev.number}</span>
                      <span className="min-w-0 basis-full text-muted sm:basis-0 sm:flex-1 sm:truncate">{ev.title ?? t('cal.untitled')}</span>
                      {ev.status && <StatusBadge kind="cal" value={ev.status} />}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <EventDrawer event={selected} onOpenChange={(open) => { if (!open) setSelected(null) }} />
    </div>
  )
}

function EventChip({ ev, onOpen }: { ev: CalEvent; onOpen: () => void }) {
  const { t } = useT()
  return (
    <button type="button" aria-label={`${t(`cal.one.${ev.type}`)} ${ev.number}`} title={ev.title ?? undefined} onClick={onOpen}
      className={`block w-full truncate rounded border-s-2 px-1.5 py-0.5 text-start text-xs ${TONE[ev.type]}`}>
      <span className="font-semibold">{t(`cal.short.${ev.type}`)}</span>{' '}
      <span className="num">{ev.number}</span>
    </button>
  )
}
