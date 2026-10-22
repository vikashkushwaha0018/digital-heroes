import { useState } from 'react'
import {
  BarChart3,
  Building2,
  ChevronLeft,
  CircleDollarSign,
  Flag,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings2,
  Trophy,
  Users,
  X,
} from 'lucide-react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useSupabase } from '../../hooks/useSupabase.js'

const adminLinks = [
  { label: 'Overview', to: '/admin/dashboard', icon: LayoutDashboard, end: true },
  { label: 'User Management', to: '/admin/users', icon: Users },
  { label: 'Draw Management', to: '/admin/draws', icon: CircleDollarSign },
  { label: 'Charity Management', to: '/admin/charities', icon: Building2 },
  { label: 'Winner Management', to: '/admin/winners', icon: Trophy },
  { label: 'Reports & Analytics', to: '/admin/reports', icon: BarChart3 },
  { label: 'Settings', to: '/admin/settings', icon: Settings2 },
]

function AdminLayout() {
  const { client, user, profile } = useSupabase()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const navigate = useNavigate()

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError('')
    try {
      const { error } = await client.auth.signOut()
      if (error) throw error
      navigate('/admin/login', { replace: true })
    } catch (error) {
      setSignOutError(error.message || 'Unable to sign out. Please retry.')
    } finally {
      setSigningOut(false)
    }
  }

  const sidebar = (
    <div className="flex h-full flex-col bg-[#111d21] text-slate-300">
      <div className="flex h-[76px] items-center justify-between border-b border-white/10 px-5">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-300 text-[#10221a]">
            <Flag size={20} />
          </span>
          <div>
            <p className="text-sm font-semibold tracking-tight text-white">Digital Heroes</p>
            <p className="text-[11px] uppercase tracking-[0.15em] text-slate-500">Admin console</p>
          </div>
        </div>
        <button
          aria-label="Close navigation"
          className="rounded-lg p-2 text-slate-400 hover:bg-white/10 lg:hidden"
          onClick={() => setMobileOpen(false)}
          type="button"
        >
          <X size={19} />
        </button>
      </div>
      <nav aria-label="Admin navigation" className="flex-1 space-y-1 px-3 py-5">
        <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
          Workspace
        </p>
        {adminLinks.map(({ label, to, icon: Icon, end }) => (
          <NavLink
            end={end}
            key={to}
            onClick={() => setMobileOpen(false)}
            to={to}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                isActive
                  ? 'bg-emerald-300 text-[#10221a] shadow-sm'
                  : 'text-slate-400 hover:bg-white/[0.06] hover:text-white'
              }`
            }
          >
            <Icon size={17} />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 p-3">
        <div className="mb-3 flex items-center gap-3 rounded-xl bg-white/[0.04] p-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-900">
            {(profile?.display_name || user?.email || 'A').slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-white">{profile?.display_name || 'Administrator'}</p>
            <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
          </div>
        </div>
        <button
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 transition hover:bg-rose-400/10 hover:text-rose-200 disabled:opacity-60"
          disabled={signingOut}
          onClick={handleSignOut}
          type="button"
        >
          <LogOut size={17} />
          {signingOut ? 'Signing out…' : 'Logout'}
        </button>
        {signOutError && <p className="mt-2 text-xs text-rose-300" role="alert">{signOutError}</p>}
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#f4f5f1] text-slate-900 lg:flex">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] lg:block">{sidebar}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="Close navigation overlay"
            className="absolute inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            type="button"
          />
          <aside className="relative h-full w-[min(86vw,300px)] shadow-2xl">{sidebar}</aside>
        </div>
      )}
      <div className="min-w-0 flex-1 lg:ml-[264px]">
        <header className="sticky top-0 z-30 flex h-[76px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-7">
          <div className="flex items-center gap-3">
            <button
              aria-label="Open navigation"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              onClick={() => setMobileOpen(true)}
              type="button"
            >
              <Menu size={21} />
            </button>
            <span className="hidden text-xs font-medium uppercase tracking-[0.14em] text-slate-400 sm:inline">
              Administrator workspace
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 sm:inline-flex">
              <span className="mr-2 mt-1 size-1.5 rounded-full bg-emerald-600" />
              Secure session
            </span>
            <span className="max-w-40 truncate text-sm font-medium text-slate-700">{user?.email}</span>
            <button
              aria-label="Return to member app"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              onClick={() => navigate('/')}
              title="Member app"
              type="button"
            >
              <ChevronLeft size={18} />
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 sm:py-9">
          <Outlet />
        </main>
        <footer className="px-4 pb-6 text-center text-xs text-slate-400 sm:px-7">
          Digital Heroes admin workspace · Access is protected by database role policies
        </footer>
      </div>
    </div>
  )
}

export default AdminLayout