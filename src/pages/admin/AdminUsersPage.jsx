import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Search, Save, UserRoundPen } from 'lucide-react'
import {
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  StatusBadge,
  TableContainer,
} from '../../components/admin/AdminPrimitives.jsx'
import {
  listAdminUsers,
  listUserScores,
  listUserSubscriptions,
  getUserSubscriptionSnapshot,
  saveUserScore,
  updateUserProfile,
  updateUserRole,
} from '../../services/adminService.js'

const inputClass =
  'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10'

function AdminUsersPage() {
  const [users, setUsers] = useState([])
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [subscriptionStatus, setSubscriptionStatus] = useState('')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState(null)
  const [profileForm, setProfileForm] = useState({ display_name: '', avatar_url: '' })
  const [scores, setScores] = useState([])
  const [subscriptions, setSubscriptions] = useState([])
  const [subscriptionSnapshot, setSubscriptionSnapshot] = useState(null)
  const [memberDetailsLoading, setMemberDetailsLoading] = useState(false)
  const [newScore, setNewScore] = useState({ score_date: '', stableford_points: '' })
  const [saving, setSaving] = useState(false)
  const pageSize = 20

  async function refreshUsers() {
    setLoading(true)
    setError('')
    try {
      const result = await listAdminUsers({ search, role, subscriptionStatus, page, pageSize })
      setUsers(result.users)
      setTotal(result.total)
      return result.users
    } catch (loadError) {
      setError(loadError.message)
      return []
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    listAdminUsers({ search, role, subscriptionStatus, page, pageSize })
      .then((result) => {
        if (!active) return
        setUsers(result.users)
        setTotal(result.total)
        setError('')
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
  }, [search, role, subscriptionStatus, page])

  async function openUser(user) {
    setSelected(user)
    setMemberDetailsLoading(true)
    setProfileForm({
      display_name: user.display_name || '',
      avatar_url: user.avatar_url || '',
    })
    setError('')
    try {
      const [userScores, userSubscriptions, currentSubscription] = await Promise.all([
        listUserScores(user.id),
        listUserSubscriptions(user.id),
        getUserSubscriptionSnapshot(user.id),
      ])
      setScores(userScores)
      setSubscriptions(userSubscriptions)
      setSubscriptionSnapshot(currentSubscription)
    } catch (loadError) {
      setError(loadError.message)
      setScores([])
      setSubscriptions([])
      setSubscriptionSnapshot(null)
    } finally {
      setMemberDetailsLoading(false)
    }
  }

  async function performAction(action, successText) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(successText)
      const refreshedUsers = await refreshUsers()
      if (selected) {
        const currentUser = refreshedUsers.find((user) => user.id === selected.id) || selected
        if (action !== null) await openUser(currentUser)
      }
      return true
    } catch (actionError) {
      setError(actionError.message)
      return false
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveProfile(event) {
    event.preventDefault()
    await performAction(
      () => updateUserProfile(selected.id, profileForm),
      'Profile changes saved.',
    )
  }

  async function handleRoleChange(nextRole) {
    const success = await performAction(
      () => updateUserRole(selected.id, nextRole),
      `Account role updated to ${nextRole}.`,
    )
    if (success) setSelected((current) => ({ ...current, role: nextRole }))
  }

  async function handleAddScore(event) {
    event.preventDefault()
    await performAction(
      async () => {
        await saveUserScore(selected.id, newScore)
        setNewScore({ score_date: '', stableford_points: '' })
      },
      'Stableford score saved.',
    )
  }

  const maxPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div>
      <PageHeading
        title="User management"
        description="Search member accounts, manage database roles, and review subscription details and retained Stableford scores."
      />
      {error && <div className="mb-4"><Notice>{error}</Notice></div>}
      {notice && <div className="mb-4"><Notice tone="success">{notice}</Notice></div>}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Search by name or email</span>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
          <input
            className={`${inputClass} w-full pl-9`}
            onChange={(event) => { setLoading(true); setPage(1); setSearch(event.target.value) }}
            placeholder="Search name or email…"
            type="search"
            value={search}
          />
        </label>
        <label className="sr-only" htmlFor="role-filter">Filter by role</label>
        <select className={inputClass} id="role-filter" onChange={(event) => { setLoading(true); setPage(1); setRole(event.target.value) }} value={role}>
          <option value="">All roles</option>
          <option value="user">User</option>
          <option value="admin">Admin</option>
        </select>
        <label className="sr-only" htmlFor="subscription-filter">Filter by subscription</label>
        <select className={inputClass} id="subscription-filter" onChange={(event) => { setLoading(true); setPage(1); setSubscriptionStatus(event.target.value) }} value={subscriptionStatus}>
          <option value="">All subscriptions</option>
          <option value="none">No subscription</option>
          {['pending', 'active', 'past_due', 'canceled', 'expired', 'invalid_period'].map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
        </select>
      </div>

      {loading ? <LoadingState label="Loading user directory…" /> : users.length ? (
        <TableContainer>
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Subscription</th>
                <th className="px-4 py-3 font-semibold">Registered</th>
                <th className="px-4 py-3 text-right font-semibold">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((user) => (
                <tr className="hover:bg-slate-50/70" key={user.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{user.display_name || '—'}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{user.email}</p>
                  </td>
                  <td className="px-4 py-3"><StatusBadge>{user.role}</StatusBadge></td>
                  <td className="px-4 py-3">
                    {user.subscription ? <StatusBadge>{user.subscription.status}</StatusBadge> : <span className="text-xs text-slate-400">No subscription</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{new Date(user.created_at).toLocaleDateString()}</td>
                  <td className="px-4 py-3 text-right">
                    <button className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-white" onClick={() => openUser(user)} type="button">
                      <UserRoundPen size={15} /> View & edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      ) : <EmptyState>No user accounts match this search.</EmptyState>}

      <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
        <span>{total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total} users` : '0 users'}</span>
        <div className="flex gap-2">
          <button aria-label="Previous page" className="rounded-lg border border-slate-200 bg-white p-2 disabled:opacity-40" disabled={page <= 1} onClick={() => { setLoading(true); setPage((value) => value - 1) }} type="button"><ChevronLeft size={17} /></button>
          <span className="px-2 py-2 text-xs">Page {page} / {maxPages}</span>
          <button aria-label="Next page" className="rounded-lg border border-slate-200 bg-white p-2 disabled:opacity-40" disabled={page >= maxPages} onClick={() => { setLoading(true); setPage((value) => value + 1) }} type="button"><ChevronRight size={17} /></button>
        </div>
      </div>

      {selected && (
        <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Member account</h2>
              <p className="mt-1 text-sm text-slate-500">{selected.email}</p>
            </div>
            <button className="text-sm font-medium text-slate-500 hover:text-slate-900" onClick={() => setSelected(null)} type="button">Close</button>
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <div className="space-y-5">
              <form className="space-y-3" onSubmit={handleSaveProfile}>
                <h3 className="text-sm font-semibold">Profile details</h3>
                <label className="block text-xs font-medium text-slate-600">Display name<input className={`${inputClass} mt-1.5 w-full`} maxLength={100} onChange={(event) => setProfileForm({ ...profileForm, display_name: event.target.value })} value={profileForm.display_name} /></label>
                <label className="block text-xs font-medium text-slate-600">Avatar URL<input className={`${inputClass} mt-1.5 w-full`} onChange={(event) => setProfileForm({ ...profileForm, avatar_url: event.target.value })} type="url" value={profileForm.avatar_url} /></label>
                <button className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" disabled={saving} type="submit"><Save size={14} /> Save profile</button>
              </form>
              <div className="border-t border-slate-100 pt-4">
                <h3 className="mb-2 text-sm font-semibold">Database role</h3>
                <select aria-label="Account role" className={inputClass} disabled={saving} onChange={(event) => handleRoleChange(event.target.value)} value={selected.role}>
                  <option value="user">User</option><option value="admin">Admin</option>
                </select>
                <p className="mt-2 text-xs text-slate-500">Role changes are written through the admin-only database function.</p>
              </div>
              <div className="border-t border-slate-100 pt-4">
                <h3 className="mb-3 text-sm font-semibold">Current effective subscription</h3>
                {memberDetailsLoading ? <p className="text-xs text-slate-500">Loading current subscription…</p> : subscriptionSnapshot && (
                  <div className="mb-3 rounded-lg border border-emerald-100 bg-emerald-50/50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium capitalize text-slate-700">
                        {subscriptionSnapshot.plan || 'No subscription'}
                      </span>
                      <StatusBadge>{subscriptionSnapshot.effective_status}</StatusBadge>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      Period end: {subscriptionSnapshot.current_period_end ? new Date(subscriptionSnapshot.current_period_end).toLocaleString() : 'not provided'}
                    </p>
                  </div>
                )}
                <h3 className="mb-2 text-sm font-semibold">Subscription history</h3>
                {memberDetailsLoading ? <p className="text-xs text-slate-500">Loading subscription records…</p> : subscriptions.length ? subscriptions.map((subscription) => {
                  return (
                    <div className="mb-2 rounded-lg bg-slate-50 p-3" key={subscription.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-slate-600">
                          {subscription.plan} · {subscription.amount} {subscription.currency}
                        </span>
                        <StatusBadge>{subscription.status}</StatusBadge>
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        Period: {subscription.current_period_start ? new Date(subscription.current_period_start).toLocaleDateString() : 'not provided'}
                        {' – '}
                        {subscription.current_period_end ? new Date(subscription.current_period_end).toLocaleDateString() : 'not provided'}
                      </p>
                      {subscription.cancel_at_period_end && (
                        <p className="mt-1 text-xs text-amber-800">Cancellation scheduled at period end.</p>
                      )}
                    </div>
                  )
                }) : <p className="text-xs text-slate-500">No subscription records.</p>}
                <p className="mt-2 text-xs text-slate-500">
                  Status is read-only here; verified payment processing is not connected.
                </p>
              </div>
            </div>
            <div>
              <h3 className="mb-3 text-sm font-semibold">Retained Stableford scores</h3>
              {memberDetailsLoading ? <p className="text-xs text-slate-500">Loading scores…</p> : scores.length ? (
                <div className="space-y-2">
                  {scores.map((score) => (
                    <form className="grid grid-cols-[1fr_100px_auto] items-center gap-2 rounded-lg bg-slate-50 p-2" key={score.id} onSubmit={(event) => { event.preventDefault(); performAction(() => saveUserScore(selected.id, score), 'Score updated.') }}>
                      <input aria-label="Score date" className="rounded-md border border-slate-200 px-2 py-1.5 text-xs" onChange={(event) => setScores((items) => items.map((item) => item.id === score.id ? { ...item, score_date: event.target.value } : item))} required type="date" value={score.score_date} />
                      <input aria-label="Stableford points" className="rounded-md border border-slate-200 px-2 py-1.5 text-xs" max="45" min="1" onChange={(event) => setScores((items) => items.map((item) => item.id === score.id ? { ...item, stableford_points: event.target.value } : item))} required type="number" value={score.stableford_points} />
                      <button className="rounded-md bg-white p-2 text-slate-600 hover:text-emerald-800" title="Save score" type="submit"><Save size={15} /></button>
                    </form>
                  ))}
                </div>
              ) : <p className="mb-4 text-xs text-slate-500">No saved scores.</p>}
              {scores.length < 5 && (
                <form className="mt-4 rounded-xl border border-dashed border-slate-300 p-3" onSubmit={handleAddScore}>
                  <p className="mb-2 text-xs font-semibold text-slate-700">Add a score</p>
                  <div className="grid grid-cols-[1fr_100px_auto] gap-2">
                    <input aria-label="New score date" className="min-w-0 rounded-md border border-slate-200 px-2 py-1.5 text-xs" onChange={(event) => setNewScore({ ...newScore, score_date: event.target.value })} required type="date" value={newScore.score_date} />
                    <input aria-label="New Stableford points" className="rounded-md border border-slate-200 px-2 py-1.5 text-xs" max="45" min="1" onChange={(event) => setNewScore({ ...newScore, stableford_points: event.target.value })} required type="number" value={newScore.stableford_points} />
                    <button className="rounded-md bg-slate-900 px-3 text-xs font-semibold text-white" type="submit">Add</button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

export default AdminUsersPage