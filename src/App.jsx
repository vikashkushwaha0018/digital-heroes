import { lazy, Suspense } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from './components/layout/AppLayout.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import CharitiesPage from './pages/CharitiesPage.jsx'
import CharityDetailPage from './pages/CharityDetailPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import AuthPage from './pages/AuthPage.jsx'
import RequireAuth from './components/auth/RequireAuth.jsx'

const AdminLoginPage = lazy(() => import('./pages/AdminLoginPage.jsx'))
const RequireAdmin = lazy(() => import('./components/auth/RequireAdmin.jsx'))
const AdminLayout = lazy(() => import('./components/admin/AdminLayout.jsx'))
const AdminOverviewPage = lazy(() => import('./pages/admin/AdminOverviewPage.jsx'))
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage.jsx'))
const AdminDrawsPage = lazy(() => import('./pages/admin/AdminDrawsPage.jsx'))
const AdminCharitiesPage = lazy(() => import('./pages/admin/AdminCharitiesPage.jsx'))
const AdminWinnersPage = lazy(() => import('./pages/admin/AdminWinnersPage.jsx'))
const AdminReportsPage = lazy(() => import('./pages/admin/AdminReportsPage.jsx'))
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage.jsx'))
const GolfScoresPage = lazy(() => import('./pages/GolfScoresPage.jsx'))
const SubscriptionPage = lazy(() => import('./pages/SubscriptionPage.jsx'))
const MemberPrizeDrawsPage = lazy(() => import('./pages/MemberPrizeDrawsPage.jsx'))
import ResetPasswordPage from './pages/ResetPasswordPage.jsx'

function RouteLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center gap-2 text-sm text-slate-500">
      <LoaderCircle className="animate-spin" size={18} />
      Loading workspace…
    </div>
  )
}

function App() {
  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route element={<RequireAdmin />}>
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="dashboard" element={<AdminOverviewPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="draws" element={<AdminDrawsPage />} />
          <Route path="charities" element={<AdminCharitiesPage />} />
          <Route path="winners" element={<AdminWinnersPage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
        </Route>
      </Route>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path='reset-password' element={<ResetPasswordPage/>}/>
      <Route element={<AppLayout />}>
        <Route path="charities" element={<CharitiesPage />} />
        <Route path="charities/:slug" element={<CharityDetailPage />} />
        <Route element={<RequireAuth />}>
          <Route index element={<DashboardPage />} />
          <Route
            path="golf"
            element={<GolfScoresPage />}
          />
          <Route path="subscription" element={<SubscriptionPage />} />
          <Route path="prizes" element={<MemberPrizeDrawsPage />} />
        </Route>
        <Route path="not-found" element={<NotFoundPage />} />
        <Route path="*" element={<Navigate to="/not-found" replace />} />
      </Route>
      </Routes>
    </Suspense>
  )
}

export default App
