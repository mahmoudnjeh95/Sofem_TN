export const isManager = (role?: string) => role === 'ADMIN' || role === 'MANAGER'

/** Every role but the shop-floor OPERATOR uses the office app (its menu is filtered per role, see nav.ts ROLE_PAGES). */
export const isOfficeRole = (role?: string) => !!role && role.toUpperCase() !== 'OPERATOR'
