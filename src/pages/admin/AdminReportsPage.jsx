import { useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  StatusBadge,
  StatCard,
} from '../../components/admin/AdminPrimitives.jsx'
import {
  formatCurrencyTotals,
  loadAdminSummary,
  loadCharityContributionReport,
} from '../../services/adminService.js'
import { Activity, BadgeCheck, CircleDollarSign, HeartHandshake, Users } from 'lucide-react'

function AdminReportsPage() {
  const [summary, setSummary] = useState(null)
  const [charityContributions, setCharityContributions] = useState([])
  const [error, setError] = useState('')
  const [charityError, setCharityError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    Promise.allSettled([loadAdminSummary(), loadCharityContributionReport()])
      .then(([summaryResult, charityResult]) => {
        if (!active) return
        if (summaryResult.status === 'fulfilled') {
          setSummary(summaryResult.value)
        } else {
          setError(summaryResult.reason.message)
        }
        if (charityResult.status === 'fulfilled') {
          setCharityContributions(charityResult.value)
        } else {
          setCharityError(charityResult.reason.message)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  if (loading) return <LoadingState label="Building analytics from live database records…" />

  const months = summary?.contributions_by_month || []
  const currencies = [...new Set(months.map((row) => row.currency))]
  const chartData =
    currencies.length === 1
      ? months.map((row) => ({
          month: new Date(`${row.month}T00:00:00`).toLocaleDateString(undefined, {
            month: 'short',
            year: '2-digit',
          }),
          contributions: Number(row.total),
        }))
      : []

  return (
    <div>
      <PageHeading
        title="Reports & analytics"
        description="Aggregate counts and financial totals are calculated in PostgreSQL for all matching records."
      />
      {error && <div className="mb-5"><Notice>{error}</Notice></div>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Registered users" value={summary?.total_users ?? 0} icon={Users} accent="slate" />
        <StatCard label="Active subscribers" value={summary?.active_subscribers ?? 0} icon={BadgeCheck} />
        <StatCard label="Prize pool totals" value={formatCurrencyTotals(summary?.prize_pool_by_currency)} icon={CircleDollarSign} accent="gold" />
        <StatCard label="Charity contribution totals" value={formatCurrencyTotals(summary?.contributions_by_currency)} icon={HeartHandshake} />
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Monthly recorded contributions</h2>
          <p className="mt-1 text-xs text-slate-500">
            Values are grouped by currency. Mixed currencies are not converted or combined.
          </p>
          {chartData.length ? (
            <div className="mt-4 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid stroke="#edf0ec" vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="contributions" fill="#168653" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : months.length ? (
            <div className="mt-5 space-y-2">
              {months.map((item) => (
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm" key={`${item.month}-${item.currency}`}>
                  <span>{new Date(`${item.month}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
                  <span className="font-medium">{new Intl.NumberFormat(undefined, { style: 'currency', currency: item.currency }).format(Number(item.total))}</span>
                </div>
              ))}
            </div>
          ) : <div className="mt-5"><EmptyState>No contribution records for the last twelve months.</EmptyState></div>}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-sky-50 text-sky-800"><Activity size={19} /></span>
            <div><h2 className="font-semibold">Draw operations</h2><p className="text-xs text-slate-500">Counts by current status</p></div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {summary?.draws_by_status?.length
              ? summary.draws_by_status.map((item) => <StatusBadge key={item.status}>{item.status}: {item.count}</StatusBadge>)
              : <span className="text-sm text-slate-400">No draws recorded.</span>}
          </div>
          <div className="mt-7 border-t border-slate-100 pt-5">
            <h3 className="text-sm font-semibold">Winner workflow</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Pending verifications</dt><dd className="font-semibold">{summary?.pending_verifications ?? 0}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Pending approved payouts</dt><dd className="font-semibold">{summary?.pending_payouts ?? 0}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Approved winners</dt><dd className="font-semibold">{summary?.winner_counts?.approved ?? 0}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Paid winners</dt><dd className="font-semibold">{summary?.winner_counts?.paid ?? 0}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Total winner records</dt><dd className="font-semibold">{summary?.winner_counts?.total ?? 0}</dd></div>
            </dl>
          </div>
        </section>
      </div>
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="font-semibold">Recorded contributions by charity</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Totals reflect contribution ledger rows only; they do not independently verify payment settlement.
          </p>
        </div>
        {charityError ? (
          <div className="mt-4"><Notice>{charityError}</Notice></div>
        ) : charityContributions.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Charity</th>
                  <th className="px-3 py-2 font-semibold">Type</th>
                  <th className="px-3 py-2 font-semibold">Records</th>
                  <th className="px-3 py-2 font-semibold">Currency</th>
                  <th className="px-3 py-2 text-right font-semibold">Ledger total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {charityContributions.map((row) => (
                  <tr key={`${row.charity_id}-${row.contribution_type}-${row.currency}`}>
                    <td className="px-3 py-3 font-medium">{row.charity_name}</td>
                    <td className="px-3 py-3 capitalize">{row.contribution_type}</td>
                    <td className="px-3 py-3">{row.record_count}</td>
                    <td className="px-3 py-3">{row.currency}</td>
                    <td className="px-3 py-3 text-right font-medium">
                      {new Intl.NumberFormat(undefined, { style: 'currency', currency: row.currency }).format(Number(row.total_amount))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-4"><EmptyState>No contribution ledger records are available.</EmptyState></div>
        )}
      </section>
      {!error && <p className="mt-5 text-xs leading-5 text-slate-400">Operational statistics are aggregated in PostgreSQL; chart data covers the last twelve months.</p>}
    </div>
  )
}

export default AdminReportsPage
