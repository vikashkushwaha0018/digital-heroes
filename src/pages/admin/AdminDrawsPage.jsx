import { useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw, Save } from 'lucide-react'
import {
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  StatusBadge,
} from '../../components/admin/AdminPrimitives.jsx'
import {
  listDraws,
  getPrizePoolFundingPercentage,
  getPrizePoolFundingAudit,
  setPrizePoolFundingPercentage,
  loadDrawPrizePoolSnapshot,
  calculateDrawPrizePool,
  listDrawEligibility,
  saveDraw,
  updateDrawStatus,
} from '../../services/adminService.js'
import { addMinorUnits } from '../../utils/prizePool.js'

const currentMonth = new Date().toISOString().slice(0, 7)

function toLocalDateTimeInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (part) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function moneyFromMinor(amountMinor, currency) {
  const amount = Number(amountMinor)
  if (!Number.isSafeInteger(amount) || !/^[A-Z]{3}$/.test(currency || '')) return 'Unavailable'
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount / 100)
}

function PoolAccountingSnapshot({ snapshot, periodStart }) {
  const periodLabel = new Date(`${periodStart}T00:00:00`).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  })
  const totalPoolMinor = addMinorUnits(snapshot.funding_minor, snapshot.opening_rollover_minor)

  return (
    <article className="rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          {periodLabel} · {snapshot.currency} · {snapshot.outcome_finalized ? 'Finalized accounting' : 'Funding snapshot · draw outcomes pending'}
        </h3>
        <span className="text-xs text-slate-500">Revision {snapshot.revision} · {new Date(snapshot.calculated_at).toLocaleString()}</span>
      </div>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-slate-500">Verified live subscription revenue</dt><dd className="mt-1 font-medium">{moneyFromMinor(snapshot.revenue_minor, snapshot.currency)}</dd></div>
        <div><dt className="text-xs text-slate-500">New pool contribution ({snapshot.funding_percentage}%)</dt><dd className="mt-1 font-medium">{moneyFromMinor(snapshot.funding_minor, snapshot.currency)}</dd></div>
        <div><dt className="text-xs text-slate-500">Opening jackpot rollover (separate)</dt><dd className="mt-1 font-medium">{moneyFromMinor(snapshot.opening_rollover_minor, snapshot.currency)}</dd></div>
        <div><dt className="text-xs text-slate-500">Calculated pool total, including opening rollover</dt><dd className="mt-1 font-semibold">{totalPoolMinor == null ? 'Unavailable' : moneyFromMinor(totalPoolMinor, snapshot.currency)}</dd></div>
        <div><dt className="text-xs text-slate-500">Closing jackpot rollover</dt><dd className="mt-1 font-medium">{snapshot.closing_rollover_minor == null ? 'Pending published results' : moneyFromMinor(snapshot.closing_rollover_minor, snapshot.currency)}</dd></div>
        <div><dt className="text-xs text-slate-500">Verified captured payments counted</dt><dd className="mt-1">{snapshot.payment_count}</dd></div>
        <div><dt className="text-xs text-slate-500">Payments excluded due to refunds</dt><dd className="mt-1">{snapshot.refunded_payment_count}</dd></div>
        <div><dt className="text-xs text-slate-500">Test/unknown-mode payments excluded</dt><dd className="mt-1">{snapshot.excluded_non_live_payment_count}</dd></div>
        <div><dt className="text-xs text-slate-500">Recorded completed payouts</dt><dd className="mt-1 font-medium">{snapshot.outcome_finalized ? moneyFromMinor(snapshot.paid_out_minor, snapshot.currency) : 'Pending winner verification'}</dd></div>
      </dl>
      <div className="mt-4 space-y-2">
        {snapshot.tier_details.map((tier) => (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm" key={tier.tier}>
            <span className="font-medium">{tier.tier.replace('_', ' ')} · {tier.allocation_percentage}%</span>
            <span>{moneyFromMinor(tier.allocation_minor, snapshot.currency)} allocated</span>
            <span>{tier.verified_winner_count == null ? 'Winner verification pending' : `${tier.verified_winner_count} verified winner(s)`}</span>
            <span>{moneyFromMinor(tier.distributable_minor, snapshot.currency)} distributable</span>
            {tier.paid_minor > 0 && <span className="text-emerald-800">{moneyFromMinor(tier.paid_minor, snapshot.currency)} recorded paid</span>}
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        The total is new pool contribution plus opening jackpot rollover; rollover is shown separately and is included only once in the total. Tier percentages apply to the new contribution. The five-number distributable amount also includes the opening rollover.
        Jackpot rollover is finalized only after publication and winner verification, and is retained only when there are no verified five-number winners.
        {!snapshot.outcome_finalized && <> Winner counts, payouts, and closing rollover are not final until the draw is published and every winner is verified.</>}
        {snapshot.outcome_finalized && snapshot.unclaimed_lower_tiers_minor > 0 && (
          <> Unclaimed lower-tier funds total {moneyFromMinor(snapshot.unclaimed_lower_tiers_minor, snapshot.currency)}; their disposition is not configured.</>
        )}
      </p>
    </article>
  )
}

function AdminDrawsPage() {
  const [draws, setDraws] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [fundingPercentage, setFundingPercentage] = useState('')
  const [savedFundingPercentage, setSavedFundingPercentage] = useState(null)
  const [fundingAudit, setFundingAudit] = useState([])
  const [poolSnapshot, setPoolSnapshot] = useState(null)
  const [poolSnapshotRequestKey, setPoolSnapshotRequestKey] = useState('')
  const [eligibility, setEligibility] = useState([])
  const [eligibilityPage, setEligibilityPage] = useState(1)
  const [eligibilityTotal, setEligibilityTotal] = useState(0)
  const [eligibilityRequestKey, setEligibilityRequestKey] = useState('')
  const [form, setForm] = useState({
    month: currentMonth,
    opens_at: '',
    closes_at: '',
  })
  const [loading, setLoading] = useState(true)
  const [poolConfigurationLoading, setPoolConfigurationLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const selectedDraw = useMemo(
    () => draws.find((draw) => draw.id === selectedId) || null,
    [draws, selectedId],
  )

  function selectDraw(draw) {
    setSelectedId(draw.id)
    setEligibilityPage(1)
    setForm({
      month: draw.period_start.slice(0, 7),
      opens_at: toLocalDateTimeInput(draw.opens_at),
      closes_at: toLocalDateTimeInput(draw.closes_at),
    })
  }

  function startNewDraw() {
    setSelectedId('')
    setForm({ month: currentMonth, opens_at: '', closes_at: '' })
  }

  async function refresh(preferredId = '') {
    setLoading(true)
    setError('')
    try {
      const result = await listDraws()
      setDraws(result)
      const nextId = preferredId || selectedId || result[0]?.id || ''
      if (nextId) {
        setSelectedId(nextId)
        const selected = result.find((draw) => draw.id === nextId)
        if (selected) {
          setForm({
            month: selected.period_start.slice(0, 7),
            opens_at: toLocalDateTimeInput(selected.opens_at),
            closes_at: toLocalDateTimeInput(selected.closes_at),
          })
        }
      }
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    listDraws()
      .then((data) => {
        if (!active) return
        setDraws(data)
        if (data.length) {
          setSelectedId((current) => current || data[0].id)
          setForm({
            month: data[0].period_start.slice(0, 7),
            opens_at: toLocalDateTimeInput(data[0].opens_at),
            closes_at: toLocalDateTimeInput(data[0].closes_at),
          })
        }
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

  useEffect(() => {
    let active = true
    Promise.all([getPrizePoolFundingPercentage(), getPrizePoolFundingAudit()])
      .then(([percentage, audit]) => {
        if (!active) return
        setSavedFundingPercentage(percentage)
        setFundingPercentage(percentage == null ? '' : String(percentage))
        setFundingAudit(audit)
      })
      .catch((loadError) => {
        if (active) setError(loadError.message)
      })
      .finally(() => {
        if (active) setPoolConfigurationLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    if (!selectedId) {
      return undefined
    }
    const requestKey = selectedId
    loadDrawPrizePoolSnapshot(selectedId)
      .then((result) => {
        if (!active) return
        setPoolSnapshot(result)
        setPoolSnapshotRequestKey(requestKey)
      })
      .catch((loadError) => {
        if (!active) return
        setPoolSnapshot(null)
        setPoolSnapshotRequestKey(requestKey)
        setError(loadError.message)
      })
    return () => {
      active = false
    }
  }, [selectedId])

  useEffect(() => {
    let active = true
    if (!selectedId) return undefined
    const requestKey = `${selectedId}:${eligibilityPage}`
    listDrawEligibility(selectedId, { page: eligibilityPage, pageSize: 20 })
      .then((result) => {
        if (!active) return
        setEligibility(result.rows)
        setEligibilityTotal(result.total)
        setEligibilityRequestKey(requestKey)
      })
      .catch((loadError) => {
        if (!active) return
        setError(loadError.message)
        setEligibility([])
        setEligibilityTotal(0)
        setEligibilityRequestKey(requestKey)
      })
    return () => {
      active = false
    }
  }, [selectedId, eligibilityPage])

  const eligibilityLoading =
    Boolean(selectedId) && eligibilityRequestKey !== `${selectedId}:${eligibilityPage}`
  const poolSnapshotLoading =
    Boolean(selectedId) && poolSnapshotRequestKey !== selectedId

  async function createOrUpdateDraw(event) {
    event.preventDefault()
    setWorking(true)
    setError('')
    setNotice('')
    try {
      const drawId = await saveDraw({ ...form, draw_id: selectedDraw?.id })
      setSelectedId(drawId)
      setNotice('Monthly draw and prize tiers saved.')
      await refresh(drawId)
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setWorking(false)
    }
  }

  async function changeStatus(event) {
    const status = event.target.value
    setWorking(true)
    setError('')
    setNotice('')
    try {
      await updateDrawStatus(selectedDraw.id, status)
      setNotice(`Draw status changed to ${status}.`)
      await refresh(selectedDraw.id)
    } catch (statusError) {
      setError(statusError.message)
    } finally {
      setWorking(false)
    }
  }

  async function saveFundingConfiguration(event) {
    event.preventDefault()
    setWorking(true)
    setError('')
    setNotice('')
    try {
      await setPrizePoolFundingPercentage(fundingPercentage)
      const [saved, audit] = await Promise.all([
        getPrizePoolFundingPercentage(),
        getPrizePoolFundingAudit(),
      ])
      setSavedFundingPercentage(saved)
      setFundingPercentage(String(saved))
      setFundingAudit(audit)
      setNotice('Prize pool funding percentage saved. Recalculate each draw to create a new accounting snapshot.')
    } catch (poolError) {
      setError(poolError.message)
    } finally {
      setWorking(false)
    }
  }

  async function calculatePool() {
    setWorking(true)
    setError('')
    setNotice('')
    try {
      const result = await calculateDrawPrizePool(selectedId)
      setPoolSnapshot(result)
      setPoolSnapshotRequestKey(selectedId)
      setNotice(result.configured
        ? 'Accounting snapshot calculated from verified payment records.'
        : 'Funding percentage is not configured. No pool amounts were calculated.')
    } catch (poolError) {
      setError(poolError.message)
    } finally {
      setWorking(false)
    }
  }

  return (
    <div>
      <PageHeading
        title="Draw management"
        description="Configure monthly periods and review prize tiers. Result simulation and publication are paused pending approved product rules."
      />
      <div className="mb-5 space-y-2">
        <Notice tone="warning">The PRD permits random draws or score-frequency-weighted draws, but exact number mapping, entry generation/format, match rules, eligibility cutoff, draw timing, and prize-pool funding require product-owner approval. No simulation or publication is available until those rules are approved.</Notice>
        <Notice tone="warning">Confirm the draw-publication guard migration is applied to the linked database before relying on database-level protection. The UI and client service block publication, but local files cannot verify remote migration history.</Notice>
      </div>
      {error && <div className="mb-4"><Notice>{error}</Notice></div>}
      {notice && <div className="mb-4"><Notice tone="success">{notice}</Notice></div>}

      <div className="grid items-start gap-6 xl:grid-cols-[0.82fr_1.4fr]">
        <form className="rounded-2xl border border-slate-200 bg-white p-5" onSubmit={createOrUpdateDraw}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><Plus className="text-emerald-800" size={18} /><h2 className="font-semibold">{selectedDraw ? 'Edit monthly draw' : 'Configure a monthly draw'}</h2></div>
            {selectedDraw && <button className="text-xs font-semibold text-emerald-800 underline" onClick={startNewDraw} type="button">Start a new draw</button>}
          </div>
          <label className="block text-xs font-semibold text-slate-600">Draw month
            <input className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm" disabled={working || selectedDraw?.status === 'published'} max="2100-12" min="2020-01" onChange={(event) => setForm({ ...form, month: event.target.value })} required type="month" value={form.month} />
          </label>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Entry window opens
            <input className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm" disabled={working || selectedDraw?.status === 'published'} onChange={(event) => setForm({ ...form, opens_at: event.target.value })} required type="datetime-local" value={form.opens_at} />
          </label>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Entry window closes
            <input className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm" disabled={working || selectedDraw?.status === 'published'} min={form.opens_at} onChange={(event) => setForm({ ...form, closes_at: event.target.value })} required type="datetime-local" value={form.closes_at} />
          </label>
          <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-500">
            A saved period starts as a private draft. To display it to members, explicitly set its status to scheduled or open in Draw operations. Drafts and cancelled periods are not visible to members. Draw method selection is pending product-owner approval; draws cannot be run or published.
          </p>
          <button className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#142126] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={working || selectedDraw?.status === 'published'} type="submit"><Save size={15} /> {selectedDraw ? 'Save draw changes' : 'Save draw period'}</button>
        </form>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div><h2 className="font-semibold">Monthly draw register</h2><p className="mt-1 text-xs text-slate-500">Historical results remain in the database after publishing.</p></div>
            <button aria-label="Refresh draws" className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" onClick={() => refresh()} type="button"><RefreshCw size={16} /></button>
          </div>
          {loading ? <LoadingState label="Loading draw periods…" /> : draws.length ? (
            <div className="space-y-2">
              {draws.map((draw) => (
              <button className={`flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-left transition ${selectedId === draw.id ? 'border-emerald-700 bg-emerald-50/70' : 'border-slate-200 hover:bg-slate-50'}`} key={draw.id} onClick={() => selectDraw(draw)} type="button">
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">{new Date(`${draw.period_start}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
                    <span className="mt-1 block text-xs capitalize text-slate-500">{draw.draw_type} method · not approved for execution</span>
                    <span className="mt-1 block text-xs text-slate-500">Opens {draw.opens_at ? new Date(draw.opens_at).toLocaleString() : 'not configured'} · Closes {draw.closes_at ? new Date(draw.closes_at).toLocaleString() : 'not configured'}</span>
                  </span>
                  <StatusBadge>{draw.status}</StatusBadge>
                </button>
              ))}
            </div>
          ) : <EmptyState>No monthly draws have been configured.</EmptyState>}
        </section>
      </div>

      {selectedDraw && (
        <section className="mt-6 grid gap-6 xl:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-semibold">Draw operations</h2><p className="mt-1 text-xs text-slate-500">Published records are immutable through this screen.</p></div>
              <StatusBadge>{selectedDraw.status}</StatusBadge>
            </div>
            <div className="mt-5 flex flex-wrap gap-3">
              {selectedDraw.status !== 'published' && (
                <label className="text-xs font-semibold text-slate-600">Status
                  <select className="ml-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal" disabled={working} onChange={changeStatus} value={selectedDraw.status}>
                    {['draft', 'scheduled', 'open', 'closed', 'cancelled'].map((status) => <option key={status} value={status}>{status}</option>)}
                  </select>
                </label>
              )}
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500">Entry window opens</dt><dd className="mt-1">{selectedDraw.opens_at ? new Date(selectedDraw.opens_at).toLocaleString() : 'Not configured'}</dd></div>
              <div><dt className="text-xs text-slate-500">Entry window closes</dt><dd className="mt-1">{selectedDraw.closes_at ? new Date(selectedDraw.closes_at).toLocaleString() : 'Not configured'}</dd></div>
              <div><dt className="text-xs text-slate-500">Draw date</dt><dd className="mt-1">Not represented in the current database schema</dd></div>
              <div><dt className="text-xs text-slate-500">Publication</dt><dd className="mt-1">{selectedDraw.published_at ? new Date(selectedDraw.published_at).toLocaleString() : 'Not published'}</dd></div>
            </dl>
            {selectedDraw.status !== 'published' && (
              <Notice tone="warning">
                Simulation and publishing are paused pending approved rules. Confirm the database publication guard migrations are applied before relying on this restriction outside the app.
              </Notice>
            )}
            {selectedDraw.status === 'published' && selectedDraw.results && <pre className="mt-4 overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs leading-5 text-emerald-100">{JSON.stringify(selectedDraw.results, null, 2)}</pre>}
          </div>

          <div className="space-y-4">
            <form className="rounded-2xl border border-slate-200 bg-white p-5" onSubmit={saveFundingConfiguration}>
              <div className="mb-4">
                <h2 className="font-semibold">Prize-pool funding configuration</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  The approved rate is 10% of verified subscription revenue. Changes are admin-only and recorded in the audit history.
                </p>
              </div>
              {poolConfigurationLoading ? <LoadingState label="Loading funding configuration…" /> : (
                <>
                  <label className="block text-xs font-semibold text-slate-600">
                    Subscription revenue allocated to prize pools (%)
                    <input
                      aria-label="Subscription revenue allocation percentage"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                      max="100"
                      min="0"
                      onChange={(event) => setFundingPercentage(event.target.value)}
                      placeholder="Not configured"
                      required
                      step="0.01"
                      type="number"
                      value={fundingPercentage}
                    />
                  </label>
                  <p className="mt-2 text-xs text-slate-500">
                    {savedFundingPercentage == null
                      ? 'Status: not configured. Pool amounts remain unavailable.'
                      : `Configured: ${savedFundingPercentage}% (changes apply to new calculations).`}
                  </p>
                  <button className="mt-3 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold disabled:opacity-50" disabled={working} type="submit">
                    Save audited percentage
                  </button>
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <h3 className="text-xs font-semibold text-slate-700">Recent configuration history</h3>
                    {fundingAudit.length ? (
                      <ul className="mt-2 space-y-2 text-xs text-slate-600">
                        {fundingAudit.map((entry) => (
                          <li key={entry.id}>
                            {entry.previous_percentage == null
                              ? `Initial setting: ${entry.new_percentage}%`
                              : `${entry.previous_percentage}% → ${entry.new_percentage}%`}
                            {' · '}{new Date(entry.changed_at).toLocaleString()}
                            {' · '}{entry.change_source === 'migration_seed' ? 'Approved default' : 'Admin change'}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500">No configuration audit entries were returned.</p>
                    )}
                  </div>
                </>
              )}
            </form>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">Verified prize-pool accounting</h2>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Only live captured Razorpay payments are included, net of processed refunds. A payment with a pending refund is excluded until it resolves. Each currency is calculated separately.
                  </p>
                  <p className="mt-1 text-xs leading-5 text-amber-800">
                    Calculated allocation is not proof of escrow, transfer, or available cash. Do not describe it as funded money.
                  </p>
                </div>
                <button
                  className="rounded-lg bg-[#142126] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={working || savedFundingPercentage == null || poolSnapshotLoading}
                  onClick={calculatePool}
                  type="button"
                >
                  {working ? 'Calculating…' : 'Calculate pool snapshot'}
                </button>
              </div>
              {poolSnapshotLoading ? <div className="mt-4"><LoadingState label="Loading pool accounting…" /></div> : !poolSnapshot?.configured ? (
                <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                  Funding percentage is not configured. No pool total is estimated or displayed.
                </p>
              ) : poolSnapshot.snapshots?.length ? (
                <div className="mt-4 space-y-4">
                  {poolSnapshot.snapshots.map((snapshot) => (
                    <PoolAccountingSnapshot key={`${snapshot.currency}-${snapshot.revision}`} periodStart={selectedDraw.period_start} snapshot={snapshot} />
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
                  No accounting snapshot exists for this draw yet. Calculate one to record verified funding for currencies with eligible payment or rollover records.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {selectedDraw && (
        <section aria-labelledby="draw-eligibility-heading" className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-4">
            <h2 className="font-semibold" id="draw-eligibility-heading">Member subscription eligibility</h2>
            <p className="mt-1 text-xs text-slate-500">
              Read-only review for the selected draw, based on its configured closing time. It does not create entries.
            </p>
          </div>
          {eligibilityLoading ? <LoadingState label="Checking member eligibility…" /> : eligibility.length ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Member</th>
                      <th className="px-3 py-2.5 font-semibold">Subscription</th>
                      <th className="px-3 py-2.5 font-semibold">Period end</th>
                      <th className="px-3 py-2.5 font-semibold">Eligibility</th>
                      <th className="px-3 py-2.5 font-semibold">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {eligibility.map((row) => (
                      <tr key={row.user_id}>
                        <td className="px-3 py-3">
                          <span className="block font-medium">{row.profile?.display_name || 'Member'}</span>
                          <span className="mt-0.5 block text-[11px] text-slate-500">{row.user_id}</span>
                        </td>
                        <td className="px-3 py-3">
                          {row.plan ? <span className="capitalize">{row.plan} · {row.subscription_status}</span> : 'None'}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {row.current_period_end ? new Date(row.current_period_end).toLocaleString() : '—'}
                        </td>
                        <td className="px-3 py-3"><StatusBadge>{row.eligible ? 'eligible' : 'not eligible'}</StatusBadge></td>
                        <td className="px-3 py-3 text-xs text-slate-600">{row.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                <span>{eligibilityTotal} member(s)</span>
                <div className="flex items-center gap-2">
                  <button aria-label="Previous eligibility page" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40" disabled={eligibilityPage <= 1} onClick={() => setEligibilityPage((page) => page - 1)} type="button">Previous</button>
                  <span>Page {eligibilityPage} / {Math.max(1, Math.ceil(eligibilityTotal / 20))}</span>
                  <button aria-label="Next eligibility page" className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40" disabled={eligibilityPage >= Math.ceil(eligibilityTotal / 20)} onClick={() => setEligibilityPage((page) => page + 1)} type="button">Next</button>
                </div>
              </div>
            </>
          ) : <EmptyState>No member eligibility records are available.</EmptyState>}
        </section>
      )}
    </div>
  )
}

export default AdminDrawsPage