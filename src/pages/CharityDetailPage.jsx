import { useEffect, useState } from 'react'
import { ArrowLeft, Building2, CalendarDays, ExternalLink, MapPin } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { getActiveCharityBySlug, listUpcomingCharityEvents } from '../services/charityService.js'
import { getSafeExternalUrl } from '../utils/externalUrl.js'

function CharityDetailPage() {
  const { slug } = useParams()
  const [charity, setCharity] = useState(null)
  const [loadedSlug, setLoadedSlug] = useState(null)
  const [events, setEvents] = useState([])
  const [eventsLoading, setEventsLoading] = useState(false)
  const [eventsError, setEventsError] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    getActiveCharityBySlug(slug)
      .then(async (item) => {
        if (!item) {
          if (active) {
            setCharity(null)
            setEvents([])
            setError('')
            setEventsError('')
            setEventsLoading(false)
            setLoadedSlug(slug)
          }
          return
        }
        if (active) {
          setCharity(item)
          setLoadedSlug(slug)
          setError('')
          setEventsError('')
          setEvents([])
          setEventsLoading(true)
        }
        try {
          const upcomingEvents = await listUpcomingCharityEvents(item.id)
          if (active) setEvents(upcomingEvents)
        } catch (loadError) {
          if (active) setEventsError(loadError.message || 'Unable to load upcoming events.')
        } finally {
          if (active) setEventsLoading(false)
        }
      })
      .catch((loadError) => {
        if (active) {
          setCharity(null)
          setError(loadError.message || 'Unable to load this charity.')
          setLoadedSlug(slug)
        }
      })
    return () => {
      active = false
    }
  }, [slug])

  if (loadedSlug !== slug) return <p className="py-12 text-center text-sm text-[#738078]" role="status">Loading charity…</p>
  if (error) return <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{error}</p>
  if (!charity) {
    return (
      <div className="rounded-2xl border border-[#e6ebe5] bg-white p-8 text-center">
        <h1 className="text-xl font-semibold">Charity not found</h1>
        <p className="mt-2 text-sm text-[#738078]">This listing may have been removed or is no longer active.</p>
        <Link className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#145b3c]" to="/charities">
          <ArrowLeft size={16} /> Return to charities
        </Link>
      </div>
    )
  }

  return (
    <article className="mx-auto max-w-4xl space-y-6">
      <Link className="inline-flex items-center gap-2 text-sm font-semibold text-[#145b3c]" to="/charities">
        <ArrowLeft size={16} /> All charities
      </Link>
      <header className="overflow-hidden rounded-3xl border border-[#e6ebe5] bg-white">
        {charity.image_url ? (
          <img alt="" className="max-h-96 w-full object-cover" src={charity.image_url} />
        ) : (
          <div className="flex h-56 items-center justify-center bg-[#eaf3ed] text-[#145b3c]"><Building2 size={44} /></div>
        )}
        <div className="p-6 sm:p-9">
          {charity.is_featured && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">Featured charity</span>}
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">{charity.name}</h1>
          <p className="mt-4 whitespace-pre-line text-sm leading-7 text-[#647169]">
            {charity.description || 'More information about this charity will be added soon.'}
          </p>
          {charity.website_url && (
            <a className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#145b3c]" href={charity.website_url} rel="noopener noreferrer" target="_blank">
              Visit charity website <ExternalLink size={15} />
            </a>
          )}
        </div>
      </header>

      <section>
        <div>
          <h2 className="text-xl font-semibold">Upcoming events</h2>
          <p className="mt-1 text-sm text-[#738078]">Community events shared by this charity.</p>
        </div>
        {eventsLoading ? (
          <p className="mt-4 rounded-xl bg-white p-5 text-sm text-[#738078]" role="status">Loading upcoming events…</p>
        ) : eventsError ? (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{eventsError}</p>
        ) : events.length ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {events.map((event) => {
              const eventUrl = getSafeExternalUrl(event.event_url)
              return (
                <article className="rounded-2xl border border-[#e6ebe5] bg-white p-5 sm:p-6" key={event.id}>
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#eaf3ed] text-[#145b3c]">
                      <CalendarDays size={19} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold">{event.title}</h3>
                      <p className="mt-1 text-sm font-medium text-[#145b3c]">
                        {new Date(event.event_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                      </p>
                    </div>
                  </div>
                  {event.location && <p className="mt-4 flex items-start gap-2 text-sm text-[#647169]"><MapPin className="mt-0.5 shrink-0" size={15} />{event.location}</p>}
                  {event.description && <p className="mt-3 whitespace-pre-line text-sm leading-6 text-[#647169]">{event.description}</p>}
                  {eventUrl && (
                    <a className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-[#145b3c] hover:underline" href={eventUrl} rel="noopener noreferrer" target="_blank">
                      Event details <ExternalLink size={14} />
                    </a>
                  )}
                </article>
              )
            })}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-[#d9e2da] bg-white p-6 text-center">
            <CalendarDays className="mx-auto text-[#738078]" size={24} />
            <p className="mt-3 text-sm font-semibold text-[#34423a]">No upcoming events yet</p>
            <p className="mt-1 text-sm text-[#738078]">There are no future events listed for this charity. Check back later for updates.</p>
          </div>
        )}
      </section>
    </article>
  )
}

export default CharityDetailPage
