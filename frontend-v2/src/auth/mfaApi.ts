import { api } from '../lib/api'

// Self-service two-factor authentication (backend/routes/mfa_routes.py). The secret is shown once, to the person who scans it.
export type MfaStart = { mfa_secret: string; otpauth_uri: string; qr_svg: string }
export type MfaStatus = { enabled: boolean; required: boolean; grace_until: string | null; in_grace: boolean; backup_codes_left: number; enrolled_at: string | null }

export const mfaStatus = () => api<MfaStatus>('/api/auth/mfa/status')
export const mfaEnroll = () => api<MfaStart>('/api/auth/mfa/enroll', { method: 'POST' })
// A wrong code answers 401: `noAuthRedirect` shows it instead of treating the session as expired.
export const mfaConfirm = async (code: string) => (await api<{ backup_codes: string[] }>('/api/auth/mfa/confirm', { method: 'POST', noAuthRedirect: true, body: { code } })).backup_codes
export const mfaDisable = (code: string) => api('/api/auth/mfa/disable', { method: 'POST', noAuthRedirect: true, body: { code } })
export const mfaNewBackupCodes = async (code: string) => (await api<{ backup_codes: string[] }>('/api/auth/mfa/backup-codes', { method: 'POST', noAuthRedirect: true, body: { code } })).backup_codes
/** While signing in (no session yet): the signed setup token stands in for the session. */
export const mfaSetupStart = (setupToken: string) => api<MfaStart>('/api/auth/mfa/setup/start', { method: 'POST', noAuthRedirect: true, body: { setup_token: setupToken } })
export const MFA_STATUS_KEY = ['mfa-status']
