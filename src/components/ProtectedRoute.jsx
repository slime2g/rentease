import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.jsx'

export default function ProtectedRoute() {
  const { session, profile, profileLoading, loading } = useAuth()
  if (loading || (session && profileLoading)) return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Loading your RentEase account…</div>
  if (!session || profile?.role !== 'admin') return <Navigate to="/login" replace />
  return <Outlet />
}
