import { useEffect, useState } from 'react'
import {
  BadgeCheck,
  CalendarClock,
  CircleHelp,
  Coins,
  LockKeyhole,
  TicketCheck,
  Trophy,
} from 'lucide-react'
import { EmptyState, LoadingState } from '../components/admin/AdminPrimitives.jsx'
import { loadMemberDrawDashboard } from '../services/memberDrawService.js'
import { getPublishedResults } from '../utils/drawPresentation.js'
import { getDrawEntryWindowState } from '../utils/drawEntryWindow.js'

const tiers = [
  { id: 'five_number', label: '5-number match', percentage: 40, rollover: true },
  { id: 'four_number', label: '4-number match', percentage: 35, rollover: false },
  { id: 'three_number', label: '3-number match', percentage: 25, rollover: false },
]

function formatDate(value, withTime = true) {
  if (!value) return 'Not configured'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not configured'
  return date.toLocaleString(undefined, withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'long' })
}

function formatPeriod(draw) {
  const date = new Date(`${draw.period_start}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? 'Monthly draw'
    : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

function money(value, currency) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(value))
}

function StateBadge({ value }) {
  const normalized = String(value).toLowerCase()
  const className = ['published', 'eligible', 'approved', 'paid'].includes(normalized)
    ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
    : ['open', 'scheduled', 'pending'].includes(normalized)
      ? 'bg-amber-50 text-amber-900 ring-amber-200'
      : ['ineligible', 'not eligible', 'expired', 'canceled', 'rejected', 'disqualified'].includes(normalized)
        ? 'bg-rose-50 text-rose-800 ring-rose-200'
        : 'bg-slate-100 text-slate-700 ring-slate-200'
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ring-1 ring-inset ${className}`}>
      {value}
    </span>
  )
}

function PrizePools({ pools, published }) {
  return (
    <div className="mt-5 grid gap-3 sm:grid-cols-3">
      {tiers.map((tier) => {
        const tierPools = pools.filter((item) => item.tier === tier.id)
        return (
          <article className="rounded-xl border border-slate-200 bg-slate-50 p-4" key={tier.id}>
            <p className="text-sm font-semibold">{tier.label}</p>
            <p className="mt-1 text-xs text-slate-500">{tier.percentage}% of the prize pool</p>
            {tierPools.length ? (
              <div className="mt-3 space-y-2">
                {tierPools.map((pool) => (
                  <div key={pool.id}>
                    <p className="text-lg font-semibold">{money(pool.total_amount, pool.currency)}</p>
                    {tier.rollover && Number(pool.rollover_amount) > 0 && (
                      <p className="mt-1 text-xs text-amber-800">
                        Includes {money(pool.rollover_amount, pool.currency)} rolled over.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500">
                {published ? 'No tier amount is recorded.' : 'Amounts are not public before results are published.'}
              </p>
            )}
            <p className="mt-2 text-xs text-slate-500">
              {tier.rollover ? 'Unclaimed jackpot rolls over.' : 'No rollover.'}
            </p>
          </article>
        )
      })}
    </div>
  )
}

function PublishedResults({ draw }) {
  const results = getPublishedResults(draw)
  if (!results) return null
  const numbers = Array.isArray(results.numbers) ? results.numbers : []
  return (
    <section className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-emerald-950">
        <BadgeCheck size={17} /> Official published results
      </div>
      {numbers.length ? (
        <div className="mt-3 flex flex-wrap gap-2" aria-label="Published winning numbers">
          {numbers.map((number, index) => (
            <span className="flex size-10 items-center justify-center rounded-full bg-[#145b3c] font-bold text-white" key={`${number}-${index}`}>
              {number}
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm text-emerald-900">The administrator published results without a number list.</p>
      )}
      <p className="mt-3 text-xs text-emerald-900">
        Published {formatDate(draw.published_at)} · {Number(results.eligible_entry_count ?? 0)} eligible entries · {Number(results.winner_count ?? 0)} winner records
      </p>
    </section>
  )
}

function DrawCard({ draw, eligibility }) {
  const isPublished = draw.status === 'published'
  const entryWindowState = getDrawEntryWindowState(draw)
  const entry = draw.member_entries[0]
  return (
    <article className="rounded-2xl border border-[#e6ebe5] bg-white p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#145b3c]">Monthly draw</p>
          <h2 className="mt-1 text-xl font-semibold">{formatPeriod(draw)}</h2>
        </div>
        <StateBadge value={draw.status} />
      </header>

      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-slate-500">Entry window status</dt>
          <dd className="mt-1 font-medium capitalize">{entryWindowState}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Entry window opens</dt>
          <dd className="mt-1 font-medium">{formatDate(draw.opens_at)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Entry window closes</dt>
          <dd className="mt-1 font-medium">{formatDate(draw.closes_at)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Draw date</dt>
          <dd className="mt-1 font-medium">
            Not configured
            {isPublished && draw.published_at && (
              <span className="block text-xs font-normal text-slate-500">
                Results published {formatDate(draw.published_at)}
              </span>
            )}
          </dd>
        </div>
      </dl>

      {draw.draw_type && (
        <p className="mt-4 text-xs text-slate-500">
          Configured draw mode: <span className="font-medium capitalize">{draw.draw_type}</span>
        </p>
      )}

      <PrizePools pools={draw.prize_pools} published={isPublished} />
      {!isPublished && (
        <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-500">
          <LockKeyhole className="mt-0.5 shrink-0" size={15} />
          Exact prize pool amounts are not shown before publication.
        </p>
      )}

      {eligibility && (
        <section className="mt-5 rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-semibold">Your eligibility and entry</h3>
            <StateBadge value={eligibility.eligible ? 'Eligible by subscription' : 'Ineligible'} />
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-600">{eligibility.reason}</p>
          {entry ? (
            <p className="mt-3 flex items-center gap-2 text-sm">
              <TicketCheck size={16} /> Your entry status: <span className="font-semibold capitalize">{entry.status}</span>
            </p>
          ) : (
            <p className="mt-3 text-sm text-slate-600">No entry is recorded for you for this draw.</p>
          )}
          <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-amber-900">
            <CircleHelp className="mt-0.5 shrink-0" size={15} />
            Eligibility is not an entry. Entry rules and draw-number selection are pending product-owner approval; member entry submission is not available.
          </p>
        </section>
      )}

      {isPublished && <PublishedResults draw={draw} />}
    </article>
  )
}

function MemberPrizeDrawsPage() {
  const [dashboard, setDashboard] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshNotice, setRefreshNotice] = useState('')

  async function refresh(showSuccess = false) {
    setLoading(true)
    setError('')
    setRefreshNotice('')
    try {
      setDashboard(await loadMemberDrawDashboard())
      if (showSuccess) setRefreshNotice('Draw information refreshed.')
    } catch (loadError) {
      setError(loadError.message || 'Unable to load prize draw information.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    loadMemberDrawDashboard()
      .then((result) => {
        if (active) setDashboard(result)
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load prize draw information.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const visibleEntries = (dashboard?.entries || []).map((entry) => ({
    ...entry,
    draw: dashboard?.entryDraws.get(entry.draw_id),
  }))
  const winners = dashboard?.winners || []

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#145b3c]">Monthly prize draws</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Prize draws</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-[#738078]">
            Review configured monthly periods, your subscription eligibility, published results, and your own entries and winnings.
          </p>
        </div>
        <button className="rounded-lg border border-[#dce4dc] bg-white px-3 py-2 text-sm font-semibold text-[#34443a] disabled:opacity-50" disabled={loading} onClick={() => refresh(true)} type="button">
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>
      {refreshNotice && <p className="text-sm text-emerald-800" role="status">{refreshNotice}</p>}

      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
        <div className="flex items-start gap-3">
          <CircleHelp className="mt-0.5 shrink-0 text-amber-800" size={20} />
          <div>
            <h2 className="font-semibold text-amber-950">Draw operation is pending approved rules</h2>
            <p className="mt-1 text-sm leading-6 text-amber-900">
              The PRD permits random or Stableford-frequency-weighted draws but does not settle the number mapping, entry generation/rules, eligibility cutoff, or draw timing. This page does not create entries or run a draw. Only results already marked published by an administrator are shown.
            </p>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading monthly draw information…" />
      ) : dashboard ? (
        <>
          <section aria-labelledby="draws-heading">
            <div className="mb-4 flex items-center gap-2">
              <CalendarClock className="text-[#145b3c]" size={19} />
              <h2 className="text-lg font-semibold" id="draws-heading">Configured monthly draws</h2>
            </div>
            {dashboard.draws.length ? (
              <div className="space-y-4">
                {dashboard.draws.map((draw) => (
                  <DrawCard
                    draw={draw}
                    eligibility={dashboard.eligibility.get(draw.id)}
                    key={draw.id}
                  />
                ))}
              </div>
            ) : (
              <EmptyState>
                No monthly draw has been configured for member display yet. An administrator must configure a period and set it to scheduled or open. Draft and cancelled draws stay private; results appear only after an authorized administrator publishes them.
              </EmptyState>
            )}
          </section>

          <section aria-labelledby="participation-heading" className="rounded-2xl border border-[#e6ebe5] bg-white p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <TicketCheck className="text-[#145b3c]" size={20} />
              <div>
                <h2 className="font-semibold" id="participation-heading">Your participation history</h2>
                <p className="text-xs text-[#738078]">Only entry records belonging to your account are shown.</p>
              </div>
            </div>
            {visibleEntries.length ? (
              <div className="mt-4 divide-y divide-slate-100">
                {visibleEntries.map((entry) => (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-3" key={entry.id}>
                    <div>
                      <p className="font-medium">{entry.draw ? formatPeriod(entry.draw) : 'Historical draw'}</p>
                      <p className="mt-1 text-xs text-slate-500">Recorded {formatDate(entry.created_at)}</p>
                    </div>
                    <StateBadge value={entry.status} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4"><EmptyState>No draw entries are recorded for your account.</EmptyState></div>
            )}
          </section>

          <section aria-labelledby="winnings-heading" className="rounded-2xl border border-[#e6ebe5] bg-white p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <Trophy className="text-amber-700" size={20} />
              <div>
                <h2 className="font-semibold" id="winnings-heading">Your winnings and payout status</h2>
                <p className="text-xs text-[#738078]">Winner and payment details are read from your own published-draw records.</p>
              </div>
            </div>
            {winners.length ? (
              <div className="mt-4 space-y-3">
                {winners.map((winner) => (
                  <article className="rounded-xl border border-slate-200 p-4" key={winner.id}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold">{winner.draw ? formatPeriod(winner.draw) : 'Published draw'} · {winner.tier.replaceAll('_', ' ')}</p>
                        {winner.accountingFinalized && winner.verification_status === 'approved' ? (
                          <p className="mt-1 text-lg font-semibold">{money(winner.amount_awarded, winner.currency)}</p>
                        ) : (
                          <p className="mt-1 text-sm text-slate-600">
                            {winner.verification_status === 'rejected'
                              ? 'This winner record was not approved.'
                              : 'Award amount is not final until every winner in this draw is verified.'}
                          </p>
                        )}
                      </div>
                      <StateBadge value={winner.payout_status} />
                    </div>
                    <dl className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-3">
                      <div><dt className="text-slate-500">Proof</dt><dd className="mt-1 capitalize">{winner.proof_status.replaceAll('_', ' ')}</dd></div>
                      <div><dt className="text-slate-500">Verification</dt><dd className="mt-1 capitalize">{winner.verification_status}</dd></div>
                      <div><dt className="text-slate-500">Paid at</dt><dd className="mt-1">{winner.paid_at ? formatDate(winner.paid_at) : 'Not paid'}</dd></div>
                    </dl>
                  </article>
                ))}
              </div>
            ) : (
              <div className="mt-4"><EmptyState>No published winnings are recorded for your account.</EmptyState></div>
            )}
          </section>

          <section className="rounded-2xl border border-[#e6ebe5] bg-white p-5">
            <div className="flex items-center gap-2">
              <Coins className="text-[#145b3c]" size={19} />
              <h2 className="font-semibold">Prize pool allocation</h2>
            </div>
            <p className="mt-2 text-sm leading-6 text-[#738078]">
              The PRD allocates 40% to five-number matches, 35% to four-number matches, and 25% to three-number matches. Only the unclaimed five-number jackpot rolls over. Exact pool funding amounts depend on configured, trusted subscription records and are not estimated here.
            </p>
          </section>
        </>
      ) : null}
    </div>
  )
}

export default MemberPrizeDrawsPage
