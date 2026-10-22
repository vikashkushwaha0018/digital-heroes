import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, CheckCircle2, Flag, LoaderCircle, PencilLine, Save, X } from 'lucide-react'
import { EmptyState, LoadingState, Notice, PageHeading } from '../components/admin/AdminPrimitives.jsx'
import { useSupabase } from '../hooks/useSupabase.js'
import { listMyScores, saveMyScore } from '../services/scoreService.js'
import { validateScoreInput } from '../utils/scoreValidation.js'

const initialForm = { score: '', scoreDate: '' }
const fieldClass =
  'mt-1.5 w-full rounded-xl border border-[#dce4dc] bg-white px-3.5 py-3 text-sm text-[#17251d] outline-none transition placeholder:text-[#9aa59d] focus:border-[#145b3c] focus:ring-4 focus:ring-[#145b3c]/10'

function GolfScoresPage() {
  const { user } = useSupabase()
  return <GolfScoresContent key={user?.id || 'signed-out'} userId={user?.id} />
}

function GolfScoresContent({ userId }) {
  const [scores, setScores] = useState([])
  const [form, setForm] = useState(initialForm)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const refreshScores = useCallback(async () => {
    setError('')
    try {
      setScores(await listMyScores(userId))
    } catch (loadError) {
      setError(loadError.message || 'Unable to load your golf scores.')
      throw loadError
    }
  }, [userId])

  useEffect(() => {
    let active = true
    listMyScores(userId)
      .then((data) => {
        if (active) setScores(data)
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load your golf scores.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [userId])

  function beginEdit(score) {
    setEditingId(score.id)
    setForm({
      score: String(score.stableford_points),
      scoreDate: score.score_date,
    })
    setError('')
    setSuccess('')
  }

  function cancelEdit() {
    setEditingId(null)
    setForm(initialForm)
    setError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSuccess('')

    const validationError = validateScoreInput(form)
    if (validationError) {
      setError(validationError)
      return
    }
    if (!userId) {
      setError('Your session has expired. Sign in again to submit a score.')
      return
    }

    setSubmitting(true)
    try {
      await saveMyScore(userId, { ...form, id: editingId })
      await refreshScores()
      setForm(initialForm)
      setEditingId(null)
      setSuccess(editingId ? 'Your score was updated.' : 'Your golf score was saved.')
    } catch (saveError) {
      setError(saveError.message || 'Unable to save your golf score. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-7">
      <PageHeading
        title="Submit Golf Score"
        description="Record your Stableford points for a golf round and review your latest scores."
      />

      <div className="grid items-start gap-6 lg:grid-cols-[0.85fr_1.15fr]">
        <section className="rounded-2xl border border-[#e6ebe5] bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[#eaf3ed] text-[#145b3c]">
              {editingId ? <PencilLine size={19} /> : <Flag size={19} />}
            </span>
            <div>
              <h2 className="font-semibold">{editingId ? 'Edit golf score' : 'New golf score'}</h2>
              <p className="mt-0.5 text-xs text-[#738078]">Stableford format · 1–45 points</p>
            </div>
          </div>

          {error && <div className="mb-4"><Notice>{error}</Notice></div>}
          {success && (
            <div className="mb-4">
              <Notice tone="success">
                <span className="inline-flex items-center gap-2"><CheckCircle2 size={16} />{success}</span>
              </Notice>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit} noValidate>
            <label className="block text-sm font-medium text-[#34443a]">
              Golf round date
              <span className="relative block">
                <input
                  className={fieldClass}
                  onChange={(event) => setForm({ ...form, scoreDate: event.target.value })}
                  required
                  type="date"
                  value={form.scoreDate}
                />
                <CalendarDays aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#738078]" size={17} />
              </span>
            </label>
            <label className="block text-sm font-medium text-[#34443a]">
              Stableford points
              <input
                className={fieldClass}
                inputMode="numeric"
                max="45"
                min="1"
                onChange={(event) => setForm({ ...form, score: event.target.value })}
                placeholder="Enter a whole number from 1 to 45"
                required
                step="1"
                type="number"
                value={form.score}
              />
              <span className="mt-1.5 block text-xs font-normal text-[#738078]">
                Whole numbers only. A date can have one score; edit its existing score if needed.
              </span>
            </label>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#145b3c] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#0e452d] disabled:cursor-not-allowed disabled:opacity-60"
                disabled={submitting || loading}
                type="submit"
              >
                {submitting ? <LoaderCircle className="animate-spin" size={17} /> : <Save size={17} />}
                {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Submit golf score'}
              </button>
              {editingId && (
                <button
                  className="inline-flex items-center gap-2 rounded-xl border border-[#dce4dc] px-4 py-3 text-sm font-semibold text-[#34443a] hover:bg-[#f5f7f3]"
                  onClick={cancelEdit}
                  type="button"
                >
                  <X size={16} /> Cancel edit
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-[#e6ebe5] bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-end justify-between gap-3">
            <div>
              <h2 className="font-semibold">Your latest five scores</h2>
              <p className="mt-1 text-sm text-[#738078]">Most recent round first.</p>
            </div>
            <span className="rounded-full bg-[#eaf3ed] px-3 py-1 text-xs font-semibold text-[#145b3c]">
              {scores.length} / 5
            </span>
          </div>

          {loading ? (
            <LoadingState label="Loading your scores…" />
          ) : scores.length ? (
            <>
              <ol className="divide-y divide-[#edf0ec]">
                {scores.map((score, index) => (
                  <li className="flex items-center justify-between gap-3 py-3.5 first:pt-0" key={score.id}>
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#f3f5f2] text-xs font-semibold text-[#647169]">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium text-[#17251d]">
                          {new Date(`${score.score_date}T00:00:00`).toLocaleDateString(undefined, {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </p>
                        <p className="mt-0.5 text-xs text-[#859087]">Golf round date</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-sm font-semibold text-[#145b3c]">
                        {score.stableford_points} pts
                      </span>
                      <button
                        aria-label={`Edit score for ${score.score_date}`}
                        className="rounded-lg border border-[#e6ebe5] p-2 text-[#647169] transition hover:bg-[#f5f7f3] hover:text-[#145b3c]"
                        onClick={() => beginEdit(score)}
                        type="button"
                      >
                        <PencilLine size={15} />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-4 rounded-xl bg-[#f5f7f3] px-3.5 py-3 text-xs leading-5 text-[#647169]">
                The PRD retains only your latest five rounds. When a new round becomes one of your
                latest five, the oldest retained score is replaced automatically.
              </p>
            </>
          ) : (
            <EmptyState>You have not submitted any golf scores yet.</EmptyState>
          )}
        </section>
      </div>
    </div>
  )
}

export default GolfScoresPage
