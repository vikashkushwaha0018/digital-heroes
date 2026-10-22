import { useEffect, useState } from 'react'
import { Fragment } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import {
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  StatusBadge,
  TableContainer,
} from '../../components/admin/AdminPrimitives.jsx'
import {
  getWinnerProofUrl,
  listAdminWinners,
  recordWinnerPayout,
  reviewWinner,
} from '../../services/adminService.js'

function AdminWinnersPage() {
  const [winners, setWinners] = useState([])
  const [loading, setLoading] = useState(true)
  const [workingId, setWorkingId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [references, setReferences] = useState({})

  async function refresh() {
    setLoading(true)
    setError('')
    try {
      setWinners(await listAdminWinners())
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    listAdminWinners()
      .then((data) => {
        if (active) setWinners(data)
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

  async function perform(winner, action, successMessage) {
    setWorkingId(winner.id)
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(successMessage)
      await refresh()
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setWorkingId('')
    }
  }

  async function openProof(winner) {
    setError('')
    const proofWindow = window.open('about:blank', '_blank')
    if (!proofWindow) {
      setError('Your browser blocked the proof window. Allow pop-ups for this site, then retry.')
      return
    }
    proofWindow.opener = null
    try {
      const url = await getWinnerProofUrl(winner.proof_storage_path)
      proofWindow.location.href = url
    } catch (proofError) {
      proofWindow.close()
      setError(proofError.message)
    }
  }

  return (
    <div>
      <PageHeading
        title="Winner management"
        description="Review private proof uploads, record verification decisions, and track payouts. Payout can be recorded only after approval."
        action={<button className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50" onClick={refresh} type="button"><RefreshCw size={15} /> Refresh</button>}
      />
      {error && <div className="mb-4"><Notice>{error}</Notice></div>}
      {notice && <div className="mb-4"><Notice tone="success">{notice}</Notice></div>}
      {loading ? <LoadingState label="Loading winner records…" /> : winners.length ? (
        <TableContainer>
          <table className="w-full min-w-[1050px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Winner</th>
                <th className="px-4 py-3 font-semibold">Draw / tier</th>
                <th className="px-4 py-3 font-semibold">Award</th>
                <th className="px-4 py-3 font-semibold">Proof</th>
                <th className="px-4 py-3 font-semibold">Verification</th>
                <th className="px-4 py-3 font-semibold">Payout</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {winners.map((winner, index) => {
                const groupChanged =
                  index === 0 ||
                  winner.draw_id !== winners[index - 1].draw_id ||
                  winner.tier !== winners[index - 1].tier
                return (
                  <Fragment key={winner.id}>
                  {groupChanged && (
                    <tr className="bg-slate-50">
                      <td className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500" colSpan={7}>
                        {winner.draw?.period_start ? new Date(`${winner.draw.period_start}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'Draw'} · {winner.tier.replace('_', ' ')} tier
                      </td>
                    </tr>
                  )}
                  <tr>
                  <td className="px-4 py-3"><p className="font-medium text-slate-900">{winner.profile?.display_name || 'Member'}</p><p className="mt-1 text-[11px] text-slate-400">{winner.user_id.slice(0, 8)}…</p></td>
                  <td className="px-4 py-3"><p>{winner.draw?.period_start ? new Date(`${winner.draw.period_start}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'Draw'}</p><p className="mt-1 text-xs capitalize text-slate-500">{winner.tier.replace('_', ' ')}</p></td>
                  <td className="px-4 py-3 font-medium">{new Intl.NumberFormat(undefined, { style: 'currency', currency: winner.currency }).format(Number(winner.amount_awarded))}</td>
                  <td className="px-4 py-3">
                    {winner.proof_status === 'submitted' ? (
                      <button className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-950" onClick={() => openProof(winner)} type="button">View proof <ExternalLink size={13} /></button>
                    ) : <StatusBadge>{winner.proof_status.replace('_', ' ')}</StatusBadge>}
                  </td>
                  <td className="px-4 py-3"><StatusBadge>{winner.verification_status}</StatusBadge></td>
                  <td className="px-4 py-3"><StatusBadge>{winner.payout_status}</StatusBadge></td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {winner.proof_status === 'submitted' && winner.verification_status === 'pending' && (
                        <>
                          <button className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50" disabled={workingId === winner.id} onClick={() => perform(winner, () => reviewWinner(winner.id, false), 'Proof rejected. The winner can upload replacement proof.')} type="button">Reject</button>
                          <button className="rounded-lg bg-emerald-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50" disabled={workingId === winner.id} onClick={() => perform(winner, () => reviewWinner(winner.id, true), 'Winner proof approved.')} type="button">Approve</button>
                        </>
                      )}
                      {winner.verification_status === 'approved' && winner.payout_status === 'pending' && (
                        <form className="flex gap-1.5" onSubmit={(event) => { event.preventDefault(); perform(winner, () => recordWinnerPayout(winner.id, references[winner.id]), 'Payout recorded as paid.') }}>
                          <input aria-label="Payout reference" className="w-28 rounded-md border border-slate-200 px-2 py-1.5 text-xs" maxLength={120} onChange={(event) => setReferences({ ...references, [winner.id]: event.target.value })} placeholder="Reference" value={references[winner.id] || ''} />
                          <button className="rounded-lg bg-[#142126] px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50" disabled={workingId === winner.id} type="submit">Mark paid</button>
                        </form>
                      )}
                      {(winner.payout_status === 'paid' || winner.verification_status === 'rejected') && <span className="text-xs text-slate-400">No action</span>}
                    </div>
                  </td>
                  </tr>
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </TableContainer>
      ) : <EmptyState>No winner records yet. Winner records are created when an admin publishes a draw.</EmptyState>}
    </div>
  )
}

export default AdminWinnersPage