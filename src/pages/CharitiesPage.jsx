import { useEffect, useState } from 'react'
import { ArrowRight, Building2, Heart, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useSupabase } from '../hooks/useSupabase.js'
import {
  listActiveCharities,
  getMyCharityPreferences,
  updateMyCharityPreferences,
} from '../services/charityService.js'
import { filterCharities } from '../utils/charity.js'

const inputClass =
  'mt-1.5 w-full rounded-lg border border-[#dce4dc] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#145b3c] focus:ring-2 focus:ring-[#145b3c]/15'

function CharityImage({ charity, className = '' }) {
  const [failed, setFailed] = useState(false)
  if (!charity.image_url || failed) {
    return (
      <div className={`flex items-center justify-center bg-[#eaf3ed] text-[#145b3c] ${className}`}>
        <Building2 size={28} />
      </div>
    )
  }
  return (
    <img
      alt=""
      className={className}
      onError={() => setFailed(true)}
      src={charity.image_url}
    />
  )
}

function CharityPreferences({ charities, selectedId, percentage, onSaved }) {
  const [charityId, setCharityId] = useState(selectedId || '')
  const [contributionPercentage, setContributionPercentage] = useState(String(percentage ?? 10))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await updateMyCharityPreferences(charityId, contributionPercentage)
      setNotice('Your charity preference has been saved.')
      onSaved(charityId, Number(contributionPercentage))
    } catch (saveError) {
      setError(saveError.message || 'Unable to save your charity preference.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="mb-8 grid gap-4 rounded-2xl border border-[#dce4dc] bg-white p-5 sm:grid-cols-[1fr_180px_auto] sm:items-end"
      onSubmit={handleSubmit}
    >
      <label className="text-sm font-medium text-[#34443a]">
        Your selected charity
        <select
          className={inputClass}
          onChange={(event) => setCharityId(event.target.value)}
          required
          value={charityId}
        >
          <option value="" disabled>Select an active charity</option>
          {charities.map((charity) => (
            <option key={charity.id} value={charity.id}>{charity.name}</option>
          ))}
        </select>
      </label>
      <label className="text-sm font-medium text-[#34443a]">
        Contribution share
        <div className="relative">
          <input
            className={inputClass}
            max="100"
            min="10"
            onChange={(event) => setContributionPercentage(event.target.value)}
            required
            step="0.01"
            type="number"
            value={contributionPercentage}
          />
          <span className="absolute right-3 top-4 text-sm text-[#738078]">%</span>
        </div>
      </label>
      <button
        className="rounded-lg bg-[#145b3c] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        disabled={saving || !charityId}
        type="submit"
      >
        {saving ? 'Saving…' : 'Save preference'}
      </button>
      <p className="text-xs leading-5 text-[#738078] sm:col-span-3">
        The current account setting is 10–100%. No contribution is recorded or charged until verified payment processing is connected.
      </p>
      {(error || notice) && (
        <p className={`text-sm sm:col-span-3 ${error ? 'text-red-700' : 'text-emerald-800'}`} role={error ? 'alert' : 'status'}>
          {error || notice}
        </p>
      )}
    </form>
  )
}

function CharitiesPage() {
  const { user } = useSupabase()
  const userId = user?.id
  const [charities, setCharities] = useState([])
  const [preferences, setPreferences] = useState(null)
  const [search, setSearch] = useState('')
  const [featuredOnly, setFeaturedOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [preferenceError, setPreferenceError] = useState('')

  useEffect(() => {
    let active = true
    Promise.allSettled([
      listActiveCharities(),
      userId ? getMyCharityPreferences() : Promise.resolve(null),
    ]).then(([charityResult, preferenceResult]) => {
      if (!active) return
      if (charityResult.status === 'fulfilled') {
        setCharities(charityResult.value)
        setError('')
      } else {
        setError(charityResult.reason.message || 'Unable to load the charity directory.')
      }
      if (preferenceResult.status === 'fulfilled') {
        setPreferences(preferenceResult.value)
        setPreferenceError('')
      } else if (userId) {
        setPreferenceError(preferenceResult.reason.message || 'Unable to load your saved charity preference.')
      }
    })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [userId])

  const visibleCharities = filterCharities(charities, { search, featuredOnly })

  return (
    <div className="space-y-7">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#145b3c]">Give back</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Choose a cause that matters to you.</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[#738078]">
          Explore active charity partners, learn about their work, and choose where your membership contribution is directed.
        </p>
      </header>

      {user && charities.length > 0 && preferences && (
        <CharityPreferences
          charities={charities}
          onSaved={(selectedId, contributionPercentage) => {
            setPreferences({ selected_charity_id: selectedId, contribution_percentage: contributionPercentage })
          }}
          percentage={preferences.contribution_percentage}
          selectedId={preferences.selected_charity_id}
        />
      )}
      {user && preferenceError && <p className="text-sm text-red-700" role="alert">{preferenceError}</p>}
      {error && <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{error}</p>}

      <section aria-label="Charity search and filters" className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-3 text-[#859087]" size={18} />
          <span className="sr-only">Search charities</span>
          <input
            className="w-full rounded-lg border border-[#dce4dc] bg-white py-2.5 pl-10 pr-3 text-sm outline-none focus:border-[#145b3c] focus:ring-2 focus:ring-[#145b3c]/15"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search charities"
            type="search"
            value={search}
          />
        </label>
        <label className="flex items-center gap-2 rounded-lg border border-[#dce4dc] bg-white px-3 py-2 text-sm text-[#34443a]">
          <input checked={featuredOnly} onChange={(event) => setFeaturedOnly(event.target.checked)} type="checkbox" />
          Featured only
        </label>
      </section>

      {loading ? (
        <p className="py-10 text-center text-sm text-[#738078]" role="status">Loading active charities…</p>
      ) : visibleCharities.length ? (
        <section className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {visibleCharities.map((charity) => (
            <article className="overflow-hidden rounded-2xl border border-[#e6ebe5] bg-white" key={charity.id}>
              <CharityImage charity={charity} className="h-44 w-full object-cover" />
              <div className="p-5">
                <div className="flex items-center gap-2">
                  <h2 className="font-semibold">{charity.name}</h2>
                  {charity.is_featured && <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Featured</span>}
                </div>
                <p className="mt-2 line-clamp-3 min-h-[4.5rem] text-sm leading-6 text-[#738078]">
                  {charity.description || 'More information about this charity will be added soon.'}
                </p>
                <div className="mt-5 flex items-center justify-between gap-3">
                  <Link className="inline-flex items-center gap-2 text-sm font-semibold text-[#145b3c] hover:text-[#0e452d]" to={`/charities/${charity.slug}`}>
                    View charity <ArrowRight size={16} />
                  </Link>
                  {user ? <Heart className="text-[#145b3c]" size={18} /> : <Link className="text-xs font-semibold text-[#145b3c]" to="/signup">Choose at signup</Link>}
                </div>
              </div>
            </article>
          ))}
        </section>
      ) : !error ? (
        <div className="rounded-2xl border border-dashed border-[#dce4dc] bg-white p-10 text-center text-sm text-[#738078]">
          {charities.length ? 'No charities match those filters.' : 'No active charities are listed yet.'}
        </div>
      ) : null}

      <section className="rounded-2xl border border-[#dce4dc] bg-white p-5">
        <h2 className="font-semibold">Independent donations</h2>
        <p className="mt-1 text-sm leading-6 text-[#738078]">
          Independent donations are part of the planned charity model, but payment checkout and verified payment recording are not connected yet. No donation can be submitted or marked as paid in this MVP.
        </p>
      </section>
    </div>
  )
}

export default CharitiesPage
