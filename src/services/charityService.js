import { supabase } from './supabaseClient.js'
import { validateContributionPercentage } from '../utils/charity.js'
import { getSafeExternalUrl } from '../utils/externalUrl.js'

const charityFields =
  'id, name, slug, description, website_url, image_url, is_featured, is_active'
const eventFields =
  'id, charity_id, title, description, event_at, location, event_url'

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set the VITE_SUPABASE_URL and public key.')
  }
  return supabase
}

function throwIfError(error) {
  if (error) throw new Error(error.message || 'Unable to load charity information.')
}

export async function listActiveCharities() {
  const client = requireClient()
  const { data, error } = await client
    .from('charities')
    .select(charityFields)
    .eq('is_active', true)
    .order('is_featured', { ascending: false })
    .order('name')
    .limit(200)
  throwIfError(error)
  return data
}

export async function getActiveCharityBySlug(slug) {
  const client = requireClient()
  const { data, error } = await client
    .from('charities')
    .select(charityFields)
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()
  throwIfError(error)
  return data
}

export async function listUpcomingCharityEvents(charityId) {
  const client = requireClient()
  const { data, error } = await client
    .from('charity_events')
    .select(eventFields)
    .eq('charity_id', charityId)
    .gte('event_at', new Date().toISOString())
    .order('event_at')
    .limit(50)
  throwIfError(error)
  return data
}

export async function getMyCharityPreferences() {
  const client = requireClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  throwIfError(authError)
  if (!authData.user) throw new Error('Sign in to manage your charity preference.')

  const { data, error } = await client
    .from('profiles')
    .select('selected_charity_id, contribution_percentage')
    .eq('id', authData.user.id)
    .single()
  throwIfError(error)
  return data
}

export async function updateMyCharityPreferences(charityId, contributionPercentage) {
  const percentage = validateContributionPercentage(contributionPercentage)

  const client = requireClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  throwIfError(authError)
  if (!authData.user) throw new Error('Sign in to manage your charity preference.')

  const { error } = await client
    .from('profiles')
    .update({
      selected_charity_id: charityId || null,
      contribution_percentage: percentage,
    })
    .eq('id', authData.user.id)
  throwIfError(error)
}

export async function listAdminCharityEvents(charityId) {
  const client = requireClient()
  const query = client
    .from('charity_events')
    .select(eventFields)
    .order('event_at')
  const { data, error } = await (charityId ? query.eq('charity_id', charityId) : query)
  throwIfError(error)
  return data
}

export async function saveCharityEvent(event) {
  const client = requireClient()
  const eventUrl = event.event_url.trim()
  const safeEventUrl = eventUrl ? getSafeExternalUrl(eventUrl) : null
  if (eventUrl && !safeEventUrl) throw new Error('Event URL must be a valid HTTPS link.')

  const payload = {
    charity_id: event.charity_id,
    title: event.title.trim(),
    description: event.description.trim(),
    event_at: new Date(event.event_at).toISOString(),
    location: event.location.trim() || null,
    event_url: safeEventUrl,
  }
  const { error } = event.id
    ? await client.from('charity_events').update(payload).eq('id', event.id)
    : await client.from('charity_events').insert(payload)
  throwIfError(error)
}

export async function deleteCharityEvent(eventId) {
  const client = requireClient()
  const { error } = await client.from('charity_events').delete().eq('id', eventId)
  throwIfError(error)
}
