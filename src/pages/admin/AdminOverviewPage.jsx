import { useEffect, useState } from 'react'
import {
  Activity,
  BadgeCheck,
  Building2,
  CircleDollarSign,
  HeartHandshake,
  TicketCheck,
  Users,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Link } from 'react-router-dom'
import {
  LoadingState,
  Notice,
  PageHeading,
  StatCard,
  StatusBadge,
} from '../../components/admin/AdminPrimitives.jsx'
import { formatCurrencyTotals, loadAdminSummary } from '../../services/adminService.js'

function AdminOverviewPage() {
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    loadAdminSummary()
      .then((data) => {
        if (active) setSummary(data)
      })
      .catch((loadError) => {
        if (active) setError(loadError.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  if (loading) return <LoadingState label="Loading live platform summary…" />

  const upcoming = summary?.upcoming_draw
  const userGrowth =
    summary?.user_growth_by_month?.map((item) => ({
      month: new Date(`${item.month}T00:00:00`).toLocaleDateString(undefined, {
        month: 'short',
        year: '2-digit',
      }),
      users: Number(item.count),
    })) || []
  const cards = [
    { label: 'Registered users', value: summary?.total_users ?? 0, icon: Users, accent: 'slate' },
    { label: 'Active subscribers', value: summary?.active_subscribers ?? 0, icon: BadgeCheck, accent: 'emerald' },
    { label: 'Prize pool balance', value: formatCurrencyTotals(summary?.prize_pool_by_currency), icon: CircleDollarSign, accent: 'gold' },
    { label: 'Charity contributions', value: formatCurrencyTotals(summary?.contributions_by_currency), icon: HeartHandshake, accent: 'emerald' },
    { label: 'Pending verification', value: summary?.pending_verifications ?? 0, icon: Activity, accent: 'blue' },
    { label: 'Pending payouts', value: summary?.pending_payouts ?? 0, icon: TicketCheck, accent: 'gold' },
  ]

  return (
    <div>
      <PageHeading
        title="Overview"
        description="A live snapshot of members, charitable giving, monthly draws, and winner operations."
      />
      {error && <div className="mb-5"><Notice>{error}</Notice></div>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => <StatCard key={card.label} {...card} />)}
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800"><Activity size={19} /></span>
            <div>
              <h2 className="font-semibold text-slate-900">Member growth</h2>
              <p className="mt-0.5 text-xs text-slate-500">Registrations by month · last 12 months</p>
            </div>
          </div>
          {userGrowth.length ? (
            <div className="mt-5 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={userGrowth} margin={{ left: -18, right: 8, top: 8 }}>
                  <defs><linearGradient id="memberGrowth" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#148151" stopOpacity={0.22} /><stop offset="95%" stopColor="#148151" stopOpacity={0} /></linearGradient></defs>
                  <CartesianGrid stroke="#edf0ec" vertical={false} />
                  <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area dataKey="users" type="monotone" stroke="#14784b" strokeWidth={2.5} fill="url(#memberGrowth)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="mt-8 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">Registration data will appear as members join.</p>
          )}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-amber-50 text-amber-800"><Building2 size={19} /></span>
            <div>
              <h2 className="font-semibold text-slate-900">Next monthly draw</h2>
              <p className="mt-0.5 text-xs text-slate-500">Upcoming draw operations</p>
            </div>
          </div>
          {upcoming ? (
            <div className="mt-6 rounded-xl border border-slate-200 bg-[#fafbf9] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Period</p>
              <p className="mt-2 text-xl font-semibold text-slate-900">
                {new Date(`${upcoming.period_start}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
              </p>
              <div className="mt-4 flex items-center justify-between">
                <StatusBadge>{upcoming.status}</StatusBadge>
                <span className="text-xs capitalize text-slate-500">{upcoming.draw_type} mode</span>
              </div>
              <Link className="mt-5 inline-flex text-sm font-semibold text-emerald-800 hover:text-emerald-950" to="/admin/draws">Open draw management →</Link>
            </div>
          ) : (
            <div className="mt-6 rounded-xl bg-slate-50 p-5 text-sm text-slate-500">
              No upcoming draw has been scheduled.
              <Link className="mt-3 block font-semibold text-emerald-800" to="/admin/draws">Create a monthly draw →</Link>
            </div>
          )}
          <Link className="mt-5 block text-sm font-medium text-slate-600 hover:text-slate-900" to="/admin/reports">View reporting and analytics →</Link>
        </section>
      </div>
    </div>
  )
}

export default AdminOverviewPage