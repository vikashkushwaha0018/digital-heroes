import { supabase } from './supabaseClient.js'
import { validateScoreInput } from '../utils/scoreValidation.js'

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set the VITE_SUPABASE_URL and public key.')
  }
  return supabase
}

function throwIfError(error) {
  if (error) throw new Error(error.message || 'Supabase request failed.')
}

export async function loadAdminSummary() {
  const client = requireClient()
  const { data, error } = await client.rpc('admin_dashboard_summary')
  throwIfError(error)
  return data
}

export async function loadCharityContributionReport() {
  const client = requireClient()
  const { data, error } = await client.rpc('admin_charity_contribution_report')
  throwIfError(error)
  if (!Array.isArray(data)) {
    throw new Error('Charity contribution report returned an invalid response.')
  }
  return data
}

export function formatCurrencyTotals(totals = []) {
  if (!totals.length) return '—'
  return totals
    .map(({ currency, total }) =>
      new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(total)),
    )
    .join(' · ')
}

export async function listAdminUsers({
  search = '',
  role = '',
  subscriptionStatus = '',
  page = 1,
  pageSize = 20,
}) {
  const client = requireClient()
  const { data, error } = await client.functions.invoke('admin-users', {
    body: { search, role, subscriptionStatus, page, pageSize },
  })
  throwIfError(error)
  if (!data?.users) throw new Error('Admin user service returned an invalid response.')
  return data
}

export async function updateUserProfile(userId, updates) {
  const client = requireClient()
  const allowed = {
    display_name: updates.display_name?.trim() || null,
    avatar_url: updates.avatar_url?.trim() || null,
  }
  const { error } = await client.from('profiles').update(allowed).eq('id', userId)
  throwIfError(error)
}

export async function updateUserRole(userId, role) {
  const client = requireClient()
  if (!['user', 'admin'].includes(role)) throw new Error('Invalid account role.')
  const { error } = await client.rpc('set_profile_role', {
    p_user_id: userId,
    p_role: role,
  })
  throwIfError(error)
}

export async function listUserScores(userId) {
  const client = requireClient()
  const { data, error } = await client
    .from('scores')
    .select('id, score_date, stableford_points, created_at')
    .eq('user_id', userId)
    .order('score_date', { ascending: false })
    .limit(5)
  throwIfError(error)
  return data
}

export async function saveUserScore(userId, score) {
  const client = requireClient()
  const validationError = validateScoreInput({
    score: score.stableford_points,
    scoreDate: score.score_date,
  })
  if (validationError) throw new Error(validationError)
  const payload = {
    score_date: score.score_date,
    stableford_points: Number(score.stableford_points),
  }
  if (score.id) {
    const { data, error } = await client
      .from('scores')
      .update(payload)
      .eq('id', score.id)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle()
    throwIfError(error)
    if (!data) throw new Error('The score was not found for this user.')
    const retainedScores = await listUserScores(userId)
    if (!retainedScores.some((retainedScore) => retainedScore.id === score.id)) {
      throw new Error(
        'This edited date is older than the member’s five retained scores, so the score was not kept.',
      )
    }
    return
  }
  const { data, error } = await client.rpc('admin_add_score', {
    p_user_id: userId,
    p_score_date: score.score_date,
    p_stableford_points: Number(score.stableford_points),
  })
  throwIfError(error)
  const retainedScores = await listUserScores(userId)
  if (!retainedScores.some((retainedScore) => retainedScore.id === data)) {
    throw new Error(
      'This score date is older than the member’s five retained scores, so the score was not kept.',
    )
  }
}

export async function listUserSubscriptions(userId) {
  const client = requireClient()
  const { data, error } = await client
    .from('subscriptions')
    .select('id, plan, status, amount, currency, current_period_start, current_period_end, cancel_at_period_end, canceled_at, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(5)
  throwIfError(error)
  return data
}

export async function getUserSubscriptionSnapshot(userId) {
  const client = requireClient()
  const { data, error } = await client.rpc('admin_subscription_snapshot', {
    p_user_ids: [userId],
  })
  throwIfError(error)
  if (!Array.isArray(data) || data.length !== 1) {
    throw new Error('Current subscription status was not returned for this member.')
  }
  return data[0]
}

export async function listDrawEligibility(drawId, { page = 1, pageSize = 20 } = {}) {
  const client = requireClient()
  const { data, error } = await client.rpc('get_draw_eligibility', {
    p_draw_id: drawId,
    p_page: page,
    p_page_size: pageSize,
  })
  throwIfError(error)
  if (!Array.isArray(data)) {
    throw new Error('Draw eligibility service returned an invalid response.')
  }
  const userIds = [...new Set(data.map((row) => row.user_id))]
  const { data: profiles, error: profilesError } = userIds.length
    ? await client.from('profiles').select('id, display_name').in('id', userIds)
    : { data: [], error: null }
  throwIfError(profilesError)
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]))
  return {
    rows: data.map((row) => ({ ...row, profile: profilesById.get(row.user_id) })),
    total: Number(data[0]?.total_count ?? 0),
  }
}

export async function listCharities() {
  const client = requireClient()
  const { data, error } = await client
    .from('charities')
    .select('*')
    .order('is_featured', { ascending: false })
    .order('name')
  throwIfError(error)
  return data
}

export async function saveCharity(charity) {
  const client = requireClient()
  if (charity.is_featured && !charity.is_active) {
    throw new Error('Only an active charity can be featured.')
  }
  const payload = {
    name: charity.name.trim(),
    slug: charity.slug.trim().toLowerCase(),
    description: charity.description.trim(),
    website_url: charity.website_url.trim() || null,
    image_url: charity.image_url.trim() || null,
    is_featured: Boolean(charity.is_featured),
    is_active: Boolean(charity.is_active),
  }
  const { error } = charity.id
    ? await client.from('charities').update(payload).eq('id', charity.id)
    : await client.from('charities').insert(payload)
  throwIfError(error)
}

export async function deleteCharity(charityId) {
  const client = requireClient()
  const { error } = await client.from('charities').delete().eq('id', charityId)
  throwIfError(error)
}

export async function listDraws() {
  const client = requireClient()
  const { data, error } = await client
    .from('draws')
    .select('id, period_start, period_end, status, draw_type, opens_at, closes_at, configuration, results, published_at')
    .order('period_start', { ascending: false })
    .limit(100)
  throwIfError(error)
  return data
}

export async function saveDraw(draw) {
  const client = requireClient()
  const periodStart = `${draw.month}-01`
  const startDate = new Date(`${periodStart}T00:00:00.000Z`)
  if (Number.isNaN(startDate.getTime())) throw new Error('Choose a valid draw month.')
  const periodEnd = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + 1, 0))
    .toISOString()
    .slice(0, 10)
  const [drawByIdResult, drawByPeriodResult] = await Promise.all([
    draw.draw_id
      ? client.from('draws').select('id, status, configuration').eq('id', draw.draw_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    client.from('draws').select('id, status, configuration').eq('period_start', periodStart).maybeSingle(),
  ])
  throwIfError(drawByIdResult.error)
  throwIfError(drawByPeriodResult.error)
  const existing = drawByIdResult.data || drawByPeriodResult.data
  if (draw.draw_id && !drawByIdResult.data) {
    throw new Error('The selected monthly draw no longer exists.')
  }
  if (drawByIdResult.data && drawByPeriodResult.data &&
    drawByPeriodResult.data.id !== drawByIdResult.data.id) {
    throw new Error('Another monthly draw is already configured for the selected month.')
  }
  if (existing?.status === 'published') {
    throw new Error('A published draw for this month is immutable.')
  }
  if (!draw.opens_at || !draw.closes_at) {
    throw new Error('Set both entry-open and entry-close dates before saving the draw.')
  }
  const opensAt = new Date(draw.opens_at)
  const closesAt = new Date(draw.closes_at)
  if (
    Number.isNaN(opensAt.getTime()) ||
    Number.isNaN(closesAt.getTime()) ||
    closesAt <= opensAt
  ) {
    throw new Error('The entry-close time must be after the entry-open time.')
  }
  const payload = {
    period_start: periodStart,
    period_end: periodEnd,
    status: existing?.status || 'draft',
    opens_at: opensAt.toISOString(),
    closes_at: closesAt.toISOString(),
    configuration: draw.configuration || existing?.configuration || {},
  }
  const { data, error } = existing
    ? await client.from('draws').update(payload).eq('id', existing.id).select('id').single()
    : await client.from('draws').insert(payload).select('id').single()
  throwIfError(error)
  const pools = [
    { draw_id: data.id, tier: 'five_number', allocation_percentage: 40 },
    { draw_id: data.id, tier: 'four_number', allocation_percentage: 35 },
    { draw_id: data.id, tier: 'three_number', allocation_percentage: 25 },
  ]
  const { error: poolError } = await client
    .from('prize_pools')
    .upsert(pools, { onConflict: 'draw_id,tier', ignoreDuplicates: true })
  throwIfError(poolError)
  return data.id
}

export async function loadDrawPrizePools(drawId) {
  const client = requireClient()
  const { data, error } = await client
    .from('prize_pools')
    .select('id, draw_id, tier, allocation_percentage, allocated_amount, rollover_amount, total_amount, currency')
    .eq('draw_id', drawId)
    .order('allocation_percentage', { ascending: false })
  throwIfError(error)
  return data
}

export async function updateDrawPrizePool(poolId, changes) {
  const allocatedAmount = Number(changes.allocated_amount)
  const rolloverAmount = Number(changes.rollover_amount)
  if (!Number.isFinite(allocatedAmount) || allocatedAmount < 0) {
    throw new Error('Prize pool amount must be zero or greater.')
  }
  if (!Number.isFinite(rolloverAmount) || rolloverAmount < 0) {
    throw new Error('Rollover amount must be zero or greater.')
  }
  const client = requireClient()
  const { error } = await client
    .from('prize_pools')
    .update({
      allocated_amount: allocatedAmount,
      rollover_amount: rolloverAmount,
      currency: changes.currency.trim().toUpperCase(),
    })
    .eq('id', poolId)
  throwIfError(error)
}

export function createDrawSimulation() {
  throw new Error(
    'Draw simulation is paused until product owners approve the number-selection, entry, eligibility, and timing rules.',
  )
}

export async function loadDrawSimulationInputs(drawId) {
  const client = requireClient()
  const { data: entries, error: entriesError } = await client
    .from('draw_entries')
    .select('id, user_id, entry_data, status')
    .eq('draw_id', drawId)
  throwIfError(entriesError)
  return { entries }
}

export async function publishDrawSimulation() {
  throw new Error(
    'Draw publication is paused until product owners approve the number-selection, entry, eligibility, and timing rules and the database publication guard is lifted.',
  )
}

export async function updateDrawStatus(drawId, status) {
  const allowed = ['draft', 'scheduled', 'open', 'closed', 'published', 'cancelled']
  if (!allowed.includes(status) || status === 'published') {
    throw new Error('Use the publish action to publish draw results.')
  }
  const client = requireClient()
  const { error } = await client.from('draws').update({ status }).eq('id', drawId)
  throwIfError(error)
}

export async function listAdminWinners() {
  const client = requireClient()
  const { data, error } = await client
    .from('winners')
    .select('id, draw_id, draw_entry_id, user_id, prize_pool_id, tier, amount_awarded, currency, proof_status, proof_storage_path, verification_status, verified_at, payout_status, payout_reference, paid_at, created_at')
    .order('created_at', { ascending: false })
    .limit(500)
  throwIfError(error)
  const userIds = [...new Set(data.map((winner) => winner.user_id))]
  const drawIds = [...new Set(data.map((winner) => winner.draw_id))]
  const [{ data: profiles, error: profilesError }, { data: draws, error: drawsError }] =
    userIds.length
      ? await Promise.all([
          client.from('profiles').select('id, display_name').in('id', userIds),
          client.from('draws').select('id, period_start').in('id', drawIds),
        ])
      : [{ data: [], error: null }, { data: [], error: null }]
  throwIfError(profilesError)
  throwIfError(drawsError)
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]))
  const drawsById = new Map(draws.map((draw) => [draw.id, draw]))
  const tierOrder = { five_number: 1, four_number: 2, three_number: 3 }
  return data
    .map((winner) => ({
      ...winner,
      profile: profilesById.get(winner.user_id),
      draw: drawsById.get(winner.draw_id),
    }))
    .sort((first, second) => {
      const drawOrder = (second.draw?.period_start || '').localeCompare(
        first.draw?.period_start || '',
      )
      return drawOrder || tierOrder[first.tier] - tierOrder[second.tier]
    })
}

export async function getWinnerProofUrl(path) {
  const client = requireClient()
  const { data, error } = await client.storage
    .from('winner-proofs')
    .createSignedUrl(path, 300)
  throwIfError(error)
  return data.signedUrl
}

export async function reviewWinner(winnerId, approved) {
  const client = requireClient()
  const { error } = await client.rpc('review_winner', {
    p_winner_id: winnerId,
    p_approved: approved,
  })
  throwIfError(error)
}

export async function recordWinnerPayout(winnerId, reference) {
  const client = requireClient()
  const { error } = await client.rpc('record_winner_payout', {
    p_winner_id: winnerId,
    p_reference: reference || null,
  })
  throwIfError(error)
}