import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext.jsx'
import AppLayout from './components/AppLayout.jsx'
import ProtectedRoute from './components/ProtectedRoute.jsx'
import TenantProtectedRoute from './components/TenantProtectedRoute.jsx'
import LoginPage from './pages/LoginPage.jsx'
import ResetPasswordPage from './pages/ResetPasswordPage.jsx'

const DashboardPage=lazy(()=>import('./pages/DashboardPage.jsx'))
const FeaturePlaceholder=lazy(()=>import('./pages/FeaturePlaceholder.jsx'))
const PropertiesPage=lazy(()=>import('./pages/PropertiesPage.jsx'))
const RoomsPage=lazy(()=>import('./pages/RoomsPage.jsx'))
const TenantsPage=lazy(()=>import('./pages/TenantsPage.jsx'))
const PaymentsPage=lazy(()=>import('./pages/PaymentsPage.jsx'))
const RentSchedulePage=lazy(()=>import('./pages/RentSchedulePage.jsx'))
const CalendarPage=lazy(()=>import('./pages/CalendarPage.jsx'))
const NotificationsPage=lazy(()=>import('./pages/NotificationsPage.jsx'))
const MessageHistoryPage=lazy(()=>import('./pages/MessageHistoryPage.jsx'))
const AgreementsPage=lazy(()=>import('./pages/AgreementsPage.jsx'))
const MaintenancePage=lazy(()=>import('./pages/MaintenancePage.jsx'))
const ExpensesPage=lazy(()=>import('./pages/ExpensesPage.jsx'))
const ReportsPage=lazy(()=>import('./pages/ReportsPage.jsx'))
const TrashPage=lazy(()=>import('./pages/TrashPage.jsx'))
const SettingsPage=lazy(()=>import('./pages/SettingsPage.jsx'))
const TenantPortalPage=lazy(()=>import('./pages/TenantPortalPage.jsx'))

export default function App(){return <AuthProvider><Suspense fallback={<div className="grid min-h-screen place-items-center text-sm text-slate-500">Loading RentEase…</div>}><Routes>
  <Route path="/login" element={<LoginPage/>}/>
  <Route path="/reset-password" element={<ResetPasswordPage/>}/>
  <Route element={<TenantProtectedRoute/>}><Route path="/tenant" element={<TenantPortalPage/>}/></Route>
  <Route element={<ProtectedRoute/>}><Route element={<AppLayout/>}>
    <Route index element={<DashboardPage/>}/>
    <Route path="properties" element={<PropertiesPage/>}/><Route path="rooms" element={<RoomsPage/>}/>
    <Route path="tenants" element={<TenantsPage/>}/><Route path="payments" element={<PaymentsPage/>}/>
    <Route path="schedule" element={<RentSchedulePage/>}/><Route path="calendar" element={<CalendarPage/>}/><Route path="reports" element={<ReportsPage/>}/>
    <Route path="agreements" element={<AgreementsPage/>}/><Route path="maintenance" element={<MaintenancePage/>}/><Route path="expenses" element={<ExpensesPage/>}/><Route path="trash" element={<TrashPage/>}/><Route path="settings" element={<SettingsPage/>}/>
    <Route path="notifications" element={<NotificationsPage/>}/>
    <Route path="message-history" element={<MessageHistoryPage/>}/>
  </Route></Route>
  <Route path="*" element={<Navigate to="/" replace/>}/>
</Routes></Suspense></AuthProvider>}
