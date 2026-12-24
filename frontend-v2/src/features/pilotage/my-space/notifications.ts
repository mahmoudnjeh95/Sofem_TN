import { useT } from '../../../i18n'

export type Notif = { type: string; level: string; doc_id?: number; doc_type?: string; ref?: string | null; title: string; params?: Record<string, string | number>; detail?: string }
export type Notifs = { total: number; items: Notif[]; refreshed_at?: string }

export function notifLink(n: Notif): string {
  switch (n.type) {
    case 'retard': case 'soon': case 'urgent': return n.doc_id ? `/production/work-orders/${n.doc_id}` : '/production/work-orders'
    case 'stock': return '/stock/materials'
    case 'da': return '/purchasing/requests'
    case 'bc': return '/purchasing/orders?late=1'
    case 'approbation': return '/approvals'
    case 'approbation_ok': case 'approbation_non': return n.doc_type === 'FACTURE' && n.doc_id ? `/sales/invoices/${n.doc_id}` : '/'
    case 'br': return '/purchasing/receipts'
    case 'nc': return '/production/non-conformities'
    case 'maintenance': return '/production/maintenance'
    case 'atelier': return '/monitor'
    case 'charges': return '/finance/expenses?recurring=1'
    case 'suspension': return n.doc_id ? `/sales/customers/${n.doc_id}` : '/sales/customers'
    case 'contrats': case 'departs': return '/people/employees'
    default: return '/'
  }
}

/** The server's French text stays the notification's identity (read state); what is shown follows the language. */
export function useNotifText() {
  const { t, i18n } = useT()
  return (n: Notif) => (n.params && i18n.exists(`notif.${n.type}.title`)
    ? { title: t(`notif.${n.type}.title`, { ...n.params, kind: t(`notif.kind.${n.params.kind}`, { defaultValue: '' }), who: n.params.who || t('notif.someone') }), detail: n.type === 'atelier' ? n.detail : t(`notif.${n.type}.detail`, n.params) }
    : { title: n.title, detail: n.detail })
}
