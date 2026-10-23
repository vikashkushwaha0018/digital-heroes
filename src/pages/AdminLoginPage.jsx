import { useState } from 'react'
import { Eye, EyeOff, HeartHandshake, LoaderCircle, ShieldCheck } from 'lucide-react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useSupabase } from '../hooks/useSupabase.js'

function AdminLoginPage() {
  const { client, isConfigured, setupMessage, user, authLoading, profile, profileLoading } =
    useSupabase()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  if (user && (authLoading || profileLoading)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f6f2] text-sm text-slate-600">
        <LoaderCircle className="mr-2 animate-spin" size={18} />
        Checking your account…
      </div>
    )
  }

  if (user && profile?.role === 'admin') {
    return <Navigate to="/admin/dashboard" replace />
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    if (!client) {
      setError(setupMessage)
      return
    }

    setSubmitting(true)
    try {
      const { data, error: loginError } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (loginError) throw loginError

      const { data: accountProfile, error: profileError } = await client
        .from('profiles')
        .select('role')
        .eq('id', data.user.id)
        .single()

      if (profileError) {
        await client.auth.signOut()
        throw new Error(
          `Could not verify your administrator role. Apply the database migration and try again. (${profileError.message})`,
        )
      }

      if (accountProfile.role !== 'admin') {
        await client.auth.signOut()
        setError('This account does not have administrator access.')
        return
      }

      navigate('/admin/dashboard', { replace: true })
    } catch (authError) {
      setError(authError.message || 'Unable to sign in. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f4f5f1] px-4 py-10">
      <section className="grid w-full max-w-5xl overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_28px_90px_-42px_rgba(15,23,42,0.35)] lg:grid-cols-[1.05fr_0.95fr]">
        <aside className="relative hidden min-h-[620px] flex-col justify-between overflow-hidden bg-[#101c20] p-10 text-white lg:flex">
          <div className="absolute -right-24 -top-24 size-96 rounded-full border border-white/10" />
          <div className="absolute -bottom-36 -left-32 size-[430px] rounded-full border-[58px] border-emerald-300/5" />
          <Link to="/" className="relative flex w-fit items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-emerald-300 text-[#10221a]">
              <HeartHandshake size={24} />
            </span>
            <span>
              <span className="block font-semibold tracking-tight">Digital Heroes</span>
              <span className="block text-xs text-slate-400">Play for good</span>
            </span>
          </Link>
          <div className="relative max-w-md">
            <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-200/20 bg-emerald-100/5 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-200">
              <ShieldCheck size={14} />
              Administrator portal
            </span>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight">
              Good work deserves thoughtful stewardship.
            </h1>
            <p className="mt-4 text-sm leading-7 text-slate-300">
              Manage members, charitable impact, monthly draws, and winner verification from one
              secure workspace.
            </p>
          </div>
          <p className="relative text-xs text-slate-500">
            Restricted access · Sign in with your provisioned admin account
          </p>
        </aside>

        <div className="flex items-center px-6 py-10 sm:px-10 lg:px-12">
          <div className="mx-auto w-full max-w-md">
            <Link to="/" className="mb-8 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900 lg:hidden">
              <HeartHandshake size={18} />
              Digital Heroes
            </Link>
            <nav aria-label="Login type" className="mb-7 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
              <Link
                className="rounded-lg px-3 py-2.5 text-center text-sm font-medium text-slate-600 transition hover:text-emerald-800"
                to="/login"
              >
                Member Login
              </Link>
              <Link
                aria-current="page"
                className="rounded-lg bg-white px-3 py-2.5 text-center text-sm font-semibold text-emerald-800 shadow-sm"
                to="/admin/login"
              >
                Admin Login
              </Link>
            </nav>
            <div className="mb-8">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-800">
                Secure workspace
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#142126]">
                Admin sign in
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Use the email and password for your provisioned administrator account.
              </p>
            </div>

            {!isConfigured && (
              <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
                {setupMessage}
              </div>
            )}
            {error && (
              <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
                {error}
              </div>
            )}

            <form className="space-y-5" onSubmit={handleSubmit}>
              <label className="block text-sm font-medium text-slate-700">
                Email address
                <input
                  autoComplete="username"
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-700 focus:ring-4 focus:ring-emerald-700/10"
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="admin@example.com"
                  required
                  type="email"
                  value={email}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Password
                <span className="relative mt-2 block">
                  <input
                    autoComplete="current-password"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 pr-12 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-700 focus:ring-4 focus:ring-emerald-700/10"
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter your password"
                    required
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                  />
                  <button
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-900"
                    onClick={() => setShowPassword((visible) => !visible)}
                    type="button"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
              </label>
              <button
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#142126] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#20353a] focus:outline-none focus:ring-4 focus:ring-emerald-700/20 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={!isConfigured || submitting}
                type="submit"
              >
                {submitting && <LoaderCircle className="animate-spin" size={17} />}
                {submitting ? 'Verifying access…' : 'Sign in securely'}
              </button>
            </form>
            <p className="mt-7 text-center text-xs leading-5 text-slate-500">
              Admin access is granted by a database administrator.
            </p>
          </div>
        </div>
      </section>
    </main>
  )
}

export default AdminLoginPage