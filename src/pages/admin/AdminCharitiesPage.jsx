import { useEffect, useState } from 'react'
import { Building2, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import {
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  StatusBadge,
} from '../../components/admin/AdminPrimitives.jsx'
import { deleteCharity, listCharities, saveCharity } from '../../services/adminService.js'
import {
  deleteCharityEvent,
  listAdminCharityEvents,
  saveCharityEvent,
} from '../../services/charityService.js'
import { getSafeExternalUrl } from '../../utils/externalUrl.js'

const blankCharity = {
  name: '',
  slug: '',
  description: '',
  website_url: '',
  image_url: '',
  is_featured: false,
  is_active: true,
}
const fieldClass =
  'mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10'

function localDateTime(value) {
  const date = value ? new Date(value) : new Date(Date.now() + 86400000)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

function CharityEventsManager({ charity }) {
  const [expanded, setExpanded] = useState(false)
  const [events, setEvents] = useState([])
  const [form, setForm] = useState(null)
  const [editingId, setEditingId] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function refresh() {
    try {
      setEvents(await listAdminCharityEvents(charity.id))
      setError('')
    } catch (loadError) {
      setError(loadError.message || 'Unable to load charity events.')
    } finally {
      setLoading(false)
    }
  }

  async function toggleEvents() {
    const willExpand = !expanded
    setExpanded(willExpand)
    if (!willExpand) return
    setLoading(true)
    setError('')
    await refresh()
  }

  function resetForm() {
    setEditingId('')
    setForm(null)
  }

  function beginEdit(event) {
    setEditingId(event.id)
    setForm({
      title: event.title,
      description: event.description || '',
      event_at: localDateTime(event.event_at),
      location: event.location || '',
      event_url: event.event_url || '',
    })
    setError('')
    setNotice('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      if (form.event_url && !getSafeExternalUrl(form.event_url)) {
        throw new Error('Event URL must be a valid HTTPS link.')
      }
      if (new Date(form.event_at) <= new Date()) {
        throw new Error('Event time must be in the future.')
      }
      await saveCharityEvent({ ...form, id: editingId || null, charity_id: charity.id })
      setNotice(editingId ? 'Event updated.' : 'Event created.')
      resetForm()
      await refresh()
    } catch (saveError) {
      setError(saveError.message || 'Unable to save this event.')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(event) {
    if (!window.confirm(`Delete the event “${event.title}”?`)) return
    setError('')
    setNotice('')
    try {
      await deleteCharityEvent(event.id)
      setNotice('Event deleted.')
      await refresh()
    } catch (deleteError) {
      setError(deleteError.message || 'Unable to delete this event.')
    }
  }

  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <button className="text-sm font-semibold text-emerald-800 hover:text-emerald-950" onClick={toggleEvents} type="button">
        {expanded ? 'Hide events' : 'Manage upcoming events'}
      </button>
      {expanded && (
        <div className="mt-3 space-y-3">
          {error && <Notice>{error}</Notice>}
          {notice && <Notice tone="success">{notice}</Notice>}
          {loading ? <p className="text-sm text-slate-500">Loading events…</p> : events.length ? (
            <ul className="space-y-2">
              {events.map((event) => (
                <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3" key={event.id}>
                  <div>
                    <p className="text-sm font-semibold">{event.title}</p>
                    <p className="text-xs text-slate-500">{new Date(event.event_at).toLocaleString()} · {event.location || 'Location not set'}</p>
                  </div>
                  <div className="flex gap-2">
                    <button aria-label={`Edit ${event.title}`} className="rounded-lg border border-slate-200 p-2 text-slate-600" onClick={() => beginEdit(event)} type="button"><Pencil size={15} /></button>
                    <button aria-label={`Delete ${event.title}`} className="rounded-lg border border-slate-200 p-2 text-rose-700" onClick={() => handleDelete(event)} type="button"><Trash2 size={15} /></button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <EmptyState>No events have been added for this charity.</EmptyState>}

          {form ? (
            <form className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2" onSubmit={handleSubmit}>
              <label className="text-xs font-semibold text-slate-600">Title
                <input className={fieldClass} maxLength={160} onChange={(event) => setForm({ ...form, title: event.target.value })} required value={form.title} />
              </label>
              <label className="text-xs font-semibold text-slate-600">Date and time
                <input className={fieldClass} onChange={(event) => setForm({ ...form, event_at: event.target.value })} required type="datetime-local" value={form.event_at} />
              </label>
              <label className="text-xs font-semibold text-slate-600">Location
                <input className={fieldClass} maxLength={200} onChange={(event) => setForm({ ...form, location: event.target.value })} value={form.location} />
              </label>
              <label className="text-xs font-semibold text-slate-600">Event details URL (HTTPS)
                <input className={fieldClass} onChange={(event) => setForm({ ...form, event_url: event.target.value })} type="url" value={form.event_url} />
              </label>
              <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Description
                <textarea className={`${fieldClass} min-h-20`} maxLength={3000} onChange={(event) => setForm({ ...form, description: event.target.value })} value={form.description} />
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <button className="rounded-lg bg-[#142126] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">{saving ? 'Saving…' : editingId ? 'Save event' : 'Add event'}</button>
                <button className="rounded-lg border border-slate-200 px-3 py-2 text-sm" onClick={resetForm} type="button">Cancel</button>
              </div>
            </form>
          ) : (
            <button className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold" onClick={() => setForm({ title: '', description: '', event_at: localDateTime(), location: '', event_url: '' })} type="button">
              <Plus className="mr-1 inline" size={15} /> Add upcoming event
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function slugFromName(name) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function AdminCharitiesPage() {
  const [charities, setCharities] = useState([])
  const [form, setForm] = useState(blankCharity)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function refresh() {
    setLoading(true)
    setError('')
    try {
      setCharities(await listCharities())
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    listCharities()
      .then((data) => {
        if (active) setCharities(data)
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

  function beginEdit(charity) {
    setEditingId(charity.id)
    setForm({
      name: charity.name,
      slug: charity.slug,
      description: charity.description || '',
      website_url: charity.website_url || '',
      image_url: charity.image_url || '',
      is_featured: charity.is_active && charity.is_featured,
      is_active: charity.is_active,
    })
    setNotice('')
    setError('')
  }

  function resetForm() {
    setEditingId(null)
    setForm(blankCharity)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const name = form.name.trim()
      const slug = (form.slug.trim() || slugFromName(name)).toLowerCase()
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        throw new Error('Use a URL-friendly slug with lowercase letters, numbers, and hyphens.')
      }
      for (const field of ['website_url', 'image_url']) {
        if (form[field] && !['http:', 'https:'].includes(new URL(form[field]).protocol)) {
          throw new Error(`${field === 'website_url' ? 'Website' : 'Image'} URL must use HTTPS.`)
        }
      }
      await saveCharity({ ...form, id: editingId, name, slug })
      setNotice(editingId ? 'Charity listing updated.' : 'Charity listing created.')
      resetForm()
      await refresh()
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(charity) {
    if (!window.confirm(`Delete “${charity.name}”? It may be referenced by profiles or contribution records.`)) return
    setError('')
    setNotice('')
    try {
      await deleteCharity(charity.id)
      setNotice('Charity deleted.')
      await refresh()
    } catch (deleteError) {
      setError(deleteError.message)
    }
  }

  return (
    <div>
      <PageHeading
        title="Charity management"
        description="Maintain the cause directory and featured listings. Deletion is blocked by the database when records reference a charity."
      />
      {error && <div className="mb-4"><Notice>{error}</Notice></div>}
      {notice && <div className="mb-4"><Notice tone="success">{notice}</Notice></div>}

      <div className="grid items-start gap-6 xl:grid-cols-[0.85fr_1.4fr]">
        <form className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" onSubmit={handleSubmit}>
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800"><Building2 size={19} /></span>
            <div>
              <h2 className="font-semibold">{editingId ? 'Edit charity' : 'Add a charity'}</h2>
              <p className="text-xs text-slate-500">Active directory content is public.</p>
            </div>
          </div>
          <label className="block text-xs font-semibold text-slate-600">Name
            <input className={fieldClass} maxLength={160} onChange={(event) => setForm({ ...form, name: event.target.value, slug: editingId ? form.slug : slugFromName(event.target.value) })} required value={form.name} />
          </label>
          <label className="mt-4 block text-xs font-semibold text-slate-600">URL slug
            <input className={fieldClass} onChange={(event) => setForm({ ...form, slug: event.target.value })} pattern="[a-z0-9]+(-[a-z0-9]+)*" required value={form.slug} />
          </label>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Description
            <textarea className={`${fieldClass} min-h-24 resize-y`} maxLength={4000} onChange={(event) => setForm({ ...form, description: event.target.value })} value={form.description} />
          </label>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Website URL
            <input className={fieldClass} onChange={(event) => setForm({ ...form, website_url: event.target.value })} type="url" value={form.website_url} />
          </label>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Image URL
            <input className={fieldClass} onChange={(event) => setForm({ ...form, image_url: event.target.value })} type="url" value={form.image_url} />
          </label>
          <div className="mt-4 flex flex-wrap gap-4 text-sm text-slate-700">
            <label className="inline-flex items-center gap-2"><input checked={form.is_featured} onChange={(event) => setForm({ ...form, is_featured: event.target.checked })} type="checkbox" />Featured</label>
            <label className="inline-flex items-center gap-2"><input checked={form.is_active} onChange={(event) => setForm({ ...form, is_active: event.target.checked, is_featured: event.target.checked ? form.is_featured : false })} type="checkbox" />Active</label>
          </div>
          <div className="mt-6 flex gap-2">
            <button className="inline-flex items-center gap-2 rounded-lg bg-[#142126] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
              {editingId ? <Save size={16} /> : <Plus size={16} />}{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add charity'}
            </button>
            {editingId && <button className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm" onClick={resetForm} type="button"><X size={15} />Cancel</button>}
          </div>
        </form>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Directory entries · {charities.length}</h2>
          {loading ? <LoadingState label="Loading charities…" /> : charities.length ? (
            <div className="space-y-3">
              {charities.map((charity) => (
                <article className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center" key={charity.id}>
                  {charity.image_url ? <img alt="" className="size-14 rounded-xl object-cover" src={charity.image_url} /> : <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800"><Building2 size={22} /></span>}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{charity.name}</h3>{charity.is_featured && <StatusBadge tone="gold">Featured</StatusBadge>}<StatusBadge>{charity.is_active ? 'active' : 'inactive'}</StatusBadge></div>
                    <p className="mt-1 line-clamp-2 text-sm text-slate-500">{charity.description || 'No description added.'}</p>
                    <p className="mt-1 text-xs text-slate-400">/{charity.slug}</p>
                    <CharityEventsManager charity={charity} />
                  </div>
                  <div className="flex gap-2">
                    <button aria-label={`Edit ${charity.name}`} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" onClick={() => beginEdit(charity)} type="button"><Pencil size={16} /></button>
                    <button aria-label={`Delete ${charity.name}`} className="rounded-lg border border-slate-200 p-2 text-rose-700 hover:bg-rose-50" onClick={() => handleDelete(charity)} type="button"><Trash2 size={16} /></button>
                  </div>
                </article>
              ))}
            </div>
          ) : <EmptyState>No charities yet. Add a reviewed organization to start the directory.</EmptyState>}
        </section>
      </div>
    </div>
  )
}

export default AdminCharitiesPage