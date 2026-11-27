import { useEffect } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { isManager, useAuth } from './AuthProvider'

/** Gate for the whole app: anonymous → /login; shop-floor roles → legacy operator UI until it is ported. */
export function RequireAuth() {
  const { session } = useAuth()
  const operator = !!session && !isManager(session.role)
  useEffect(() => {
    if (operator) window.location.replace('/operator')
  }, [operator])
  if (!session) return <Navigate to="/login" replace />
  if (operator) return null
  return <Outlet />
}
