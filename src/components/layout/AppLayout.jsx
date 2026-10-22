import { Link, NavLink, Outlet } from 'react-router-dom'
import { useState } from 'react'
import {
  CircleHelp,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Trophy,
  Flag,
  CreditCard,
} from 'lucide-react'
import { useSupabase } from '../../hooks/useSupabase.js'

const navigation = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard, end: true },
  { label: 'Submit Golf Score', to: '/golf', icon: Flag },
  { label: 'Subscription', to: '/subscription', icon: CreditCard },
  { label: 'Charities', to: '/charities', icon: HeartHandshake },
  { label: 'Prize draws', to: '/prizes', icon: Trophy },
]

function AppLayout() {
  const { client, isConfigured, setupMessage, user } = useSupabase()
  const [signOutError, setSignOutError] = useState('')

  async function handleSignOut() {
    setSignOutError('')
    try {
      const { error } = await client.auth.signOut()
      if (error) throw error
    } catch (error) {
      setSignOutError(error.message || 'Unable to sign out. Please try again.')
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f7f3] text-[#17251d]">
      <header className="border-b border-[#e6ebe5] bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <NavLink to="/" className="flex w-fit items-center gap-3" aria-label="Digital Heroes home">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[#145b3c] text-white">
              <HeartHandshake size={22} strokeWidth={1.9} />
            </span>
            <span>
              <span className="block text-base font-bold tracking-tight">Digital Heroes</span>
              <span className="block text-xs text-[#738078]">Play for good</span>
            </span>
          </NavLink>

          <nav aria-label="Main navigation" className="flex gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navigation.map(({ label, to, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-[#eaf3ed] text-[#145b3c]'
                      : 'text-[#647169] hover:bg-[#f5f7f3] hover:text-[#17251d]'
                  }`
                }
              >
                <Icon size={17} />
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <span className="hidden max-w-40 truncate text-sm text-[#647169] sm:inline">
                  {user.user_metadata?.full_name || user.email}
                </span>
                <button
                  className="inline-flex items-center gap-2 rounded-lg border border-[#dce4dc] px-3 py-2 text-sm font-medium text-[#34443a] hover:bg-[#f5f7f3]"
                  onClick={handleSignOut}
                  type="button"
                >
                  <LogOut size={16} />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  className="rounded-lg px-3 py-2 text-sm font-semibold text-[#145b3c] hover:bg-[#eaf3ed]"
                  to="/login"
                >
                  Sign in
                </Link>
                <Link
                  className="rounded-lg bg-[#145b3c] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0e452d]"
                  to="/signup"
                >
                  Sign up
                </Link>
              </>
            )}
            <span
              className={`hidden size-2 rounded-full sm:block ${isConfigured ? 'bg-emerald-500' : 'bg-amber-500'}`}
              aria-label={isConfigured ? 'Supabase configured' : 'Supabase setup needed'}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        {signOutError && (
          <p
            className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            role="alert"
          >
            {signOutError}
          </p>
        )}
        {!isConfigured && (
          <div
            role="status"
            className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            <CircleHelp className="mt-0.5 shrink-0 text-amber-700" size={18} />
            <p>{setupMessage}</p>
          </div>
        )}
        <Outlet />
      </main>

      <footer className="mx-auto max-w-7xl px-4 pb-8 text-xs text-[#859087] sm:px-6 lg:px-8">
        Digital Heroes <span aria-hidden="true">·</span> Play for good
      </footer>
    </div>
  )
}

export default AppLayout
