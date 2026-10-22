import { LoaderCircle } from 'lucide-react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useSupabase } from '../../hooks/useSupabase.js'

function RequireAdmin() {
  const { authLoading, isConfigured, profile, profileError, profileLoading, user } =
    useSupabase()
  const location = useLocation()

  if (authLoading || (user && profileLoading)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f6f2] text-sm text-slate-600">
        <LoaderCircle className="mr-2 animate-spin" size={18} />
        Verifying administrator access…
      </div>
    )
  }

  if (!isConfigured || !user) {
    return <Navigate to="/admin/login" replace state={{ from: location }} />
  }

  if (profileError || !profile) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20">
        <section className="rounded-2xl border border-rose-200 bg-white p-6">
          <h1 className="text-lg font-semibold text-slate-900">Could not verify access</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {profileError || 'Your account profile could not be loaded.'} Apply the database
            migrations and check your Supabase connection, then try again.
          </p>
          <a
            className="mt-5 inline-flex rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
            href="/admin/login"
          >
            Return to admin login
          </a>
        </section>
      </main>
    )
  }

  if (profile.role !== 'admin') {
    return <Navigate to="/" replace state={{ adminAccessDenied: true }} />
  }

  return <Outlet />
}

export default RequireAdmin