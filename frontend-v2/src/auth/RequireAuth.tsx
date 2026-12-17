import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { canOpen } from '../app/nav'
import { isOfficeRole } from './roles'
import { useAuth } from './authContext'

/**
 * Gate for the whole app: anonymous → the welcome page (app root) or /login (any other page); shop-floor operators → the operator page (office roles may open it too);
 * an office role opening a page outside its role (typed URL, old bookmark) → its dashboard.
 */
export function RequireAuth() {
  const { session } = useAuth()
  const { pathname } = useLocation()
  if (!session) return <Navigate to={pathname === '/' && !sessionStorage.getItem('sofem-signed-out') ? '/welcome' : '/login'} replace />
  if (pathname === '/operator') return <Outlet />
  if (!isOfficeRole(session.role)) return <Navigate to="/operator" replace />
  // Say why instead of a silent jump to the dashboard (the user would think the link is broken)
  if (!canOpen(pathname, session.role)) return <Navigate to="/" replace state={{ denied: pathname }} />
  return <Outlet />
}
