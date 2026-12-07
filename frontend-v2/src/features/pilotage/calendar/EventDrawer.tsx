import { Link } from 'react-router-dom'
import { capFirst } from '../../../lib/format'
import { Drawer } from '../../../components/Drawer'
import { StatusBadge } from '../../../components/StatusBadge'
import { useT } from '../../../i18n'
import type { CalEvent } from './calendarLogic'
import { dayTitle, localeOf } from './format'

/** Details of one event, with a link to the document's v2 page. */
export function EventDrawer({ event, onOpenChange }: { event: CalEvent | null; onOpenChange: (open: boolean) => void }) {
  const { t, i18n } = useT()
  const locale = localeOf(i18n.language)
  return (
    <Drawer open={!!event} onOpenChange={onOpenChange} title={event?.number ?? ''} width="max-w-md"
      footer={event && <Link to={event.route} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('cal.open')}</Link>}>
      {event && (
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm text-muted">{t(`cal.one.${event.type}`)}</p>
            <p className="text-lg font-medium">{event.title ?? t('cal.untitled')}</p>
            {event.status && <StatusBadge kind="cal" value={event.status} />}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">{t('cal.date')}</dt>
            <dd>{capFirst(dayTitle(event.date, locale))}</dd>
            {event.time && (
              <>
                <dt className="text-muted">{t('cal.time')}</dt>
                <dd className="num">{event.endTime ? `${event.time} → ${event.endTime}` : event.time}</dd>
              </>
            )}
            {event.details.map((d) => (
              <div key={d.label} className="contents">
                <dt className="text-muted">{t(d.label)}</dt>
                <dd>{d.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Drawer>
  )
}
