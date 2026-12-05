import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.jsx'

export default function TenantProtectedRoute() {
  const { session, profile, profileLoading, loading } = useAuth()
  if (loading || (session && profileLoading)) return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Loading your RentEase account…</div>
  if (!session) return <Navigate to="/login" replace />
  if (profile?.role === 'admin') return <Navigate to="/" replace />
  if (profile?.role !== 'tenant' || !profile.tenant_id) return <Navigate to="/login" replace />
  return <Outlet />
}
