import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { isManager, useAuth } from './AuthProvider'

/** Gate for the whole app: anonymous → /login; shop-floor roles → the operator page (managers may open it too). */
export function RequireAuth() {
  const { session } = useAuth()
  const { pathname } = useLocation()
  if (!session) return <Navigate to="/login" replace />
  if (!isManager(session.role) && pathname !== '/operator') return <Navigate to="/operator" replace />
  return <Outlet />
}
