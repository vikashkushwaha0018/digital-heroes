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
  loadDrawPrizePools,
  listDrawEligibility,
  saveDraw,
  updateDrawPrizePool,
  updateDrawStatus,
} from '../../services/adminService.js'

const currentMonth = new Date().toISOString().slice(0, 7)
const amountInput =
  'w-28 rounded-lg border border-slate-200 px-2.5 py-2 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10'

function toLocalDateTimeInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (part) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function AdminDrawsPage() {
  const [draws, setDraws] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [pools, setPools] = useState([])
  const [poolDrafts, setPoolDrafts] = useState({})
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
    if (!selectedId) {
      return undefined
    }
    loadDrawPrizePools(selectedId)
      .then((result) => {
        if (!active) return
        setPools(result)
        setPoolDrafts(Object.fromEntries(result.map((pool) => [pool.id, {
          allocated_amount: pool.allocated_amount,
          rollover_amount: pool.rollover_amount,
          currency: pool.currency,
        }])))
      })
      .catch((loadError) => {
        if (active) setError(loadError.message)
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

  async function savePools(event) {
    event.preventDefault()
    setWorking(true)
    setError('')
    setNotice('')
    try {
      await Promise.all(pools.map((pool) => updateDrawPrizePool(pool.id, poolDrafts[pool.id])))
      setPools(await loadDrawPrizePools(selectedId))
      setNotice('Prize pool amounts saved.')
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
            Draw method selection is pending product-owner approval. Existing schema defaults and stored methods are informational only; they cannot be run or published.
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

          <form className="rounded-2xl border border-slate-200 bg-white p-5" onSubmit={savePools}>
            <div className="mb-4"><h2 className="font-semibold">Prize tiers</h2><p className="mt-1 text-xs text-slate-500">Set amounts from the trusted pool ledger. Only the five-number tier may roll over.</p></div>
            <div className="space-y-3">
              {pools.map((pool) => (
                <div className="grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_auto_auto]" key={pool.id}>
                  <div className="self-center"><p className="text-sm font-semibold capitalize">{pool.tier.replace('_', ' ')}</p><p className="text-xs text-slate-500">{pool.allocation_percentage}% allocation</p></div>
                  <label className="text-[11px] font-medium text-slate-500">Amount
                    <input aria-label={`${pool.tier} amount`} className={`${amountInput} mt-1 block`} min="0" onChange={(event) => setPoolDrafts({ ...poolDrafts, [pool.id]: { ...poolDrafts[pool.id], allocated_amount: event.target.value } })} required step="0.01" type="number" value={poolDrafts[pool.id]?.allocated_amount ?? pool.allocated_amount} />
                  </label>
                  <label className="text-[11px] font-medium text-slate-500">Rollover
                    <input aria-label={`${pool.tier} rollover`} className={`${amountInput} mt-1 block disabled:bg-slate-100`} disabled={pool.tier !== 'five_number'} min="0" onChange={(event) => setPoolDrafts({ ...poolDrafts, [pool.id]: { ...poolDrafts[pool.id], rollover_amount: event.target.value } })} required step="0.01" type="number" value={poolDrafts[pool.id]?.rollover_amount ?? pool.rollover_amount} />
                  </label>
                </div>
              ))}
              {!pools.length && <p className="text-sm text-slate-500">No prize tier records found. Save the draw period to create its 40% / 35% / 25% tiers.</p>}
            </div>
            {!!pools.length && <button className="mt-4 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50" disabled={working || selectedDraw.status === 'published'} type="submit">Save prize amounts</button>}
          </form>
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