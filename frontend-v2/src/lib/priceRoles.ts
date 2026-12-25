import { getSession } from './api'

const role = () => (getSession()?.role ?? '').toUpperCase()
/** Who may change a selling price on a sales document. */
export const mayPrice = () => ['ADMIN', 'MANAGER', 'FINANCE'].includes(role())
/** Who may change it on an issued invoice, or in the catalogue. */
export const isManager = () => ['ADMIN', 'MANAGER'].includes(role())
