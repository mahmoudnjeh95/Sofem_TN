import { createContext, useContext } from 'react'
import type { Session } from '../lib/api'

export type Ctx = {
  session: Session | null
  signIn: (username: string, password: string, extra?: { mfaCode?: string }) => Promise<Session>
  completePasswordSetup: (setupToken: string, newPassword: string) => Promise<Session>
  /** Starts the session of an enrolment that a sign-in asked for (stored only now, after the backup codes were shown). */
  adoptSession: (s: Session) => void
  signOut: () => void
}

export const AuthCtx = createContext<Ctx | null>(null)

export function useAuth(): Ctx {
  const c = useContext(AuthCtx)
  if (!c) throw new Error('useAuth outside AuthProvider')
  return c
}
