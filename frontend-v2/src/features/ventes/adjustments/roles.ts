import { getSession } from '../../../lib/api'

export const FINANCE = ['ADMIN', 'MANAGER', 'FINANCE']

export const CHIEF = ['ADMIN', 'MANAGER']

export const hasRole = (roles: string[]) => roles.includes(getSession()?.role ?? '')
