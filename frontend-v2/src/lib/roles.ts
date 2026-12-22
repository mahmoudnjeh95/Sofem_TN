import { getSession } from './api'

/** True when the signed-in role is one of those the server lets read something: pages skip the call otherwise (no 403). */
export const mayRead = (roles: string[]) => roles.includes((getSession()?.role ?? 'ADMIN').toUpperCase())
