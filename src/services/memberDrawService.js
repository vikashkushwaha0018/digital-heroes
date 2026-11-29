import { supabase } from './supabaseClient.js'
import { getMyDrawEligibility } from './subscriptionService.js'

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set the VITE_SUPABASE_URL and public key.')
  }
  return supabase
}

function throwIfError(error) {
  if (error) throw new Error(error.message || 'Unable to load prize draw information.')
}

export async function loadMemberDrawDashboard() {
  const client = requireClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  throwIfError(authError)
  if (!authData.user) throw new Error('Sign in to view your prize draw information.')

  const userId = authData.user.id
  const [drawResult, entryResult, winnerResult] = await Promise.all([
    client
      .from('draws')
      .select('id, period_start, period_end, status, draw_type, opens_at, closes_at, results, published_at')
      .in('status', ['scheduled', 'open', 'published'])
      .order('period_start', { ascending: false })
      .limit(24),
    client
      .from('draw_entries')
      .select('id, draw_id, status, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100),
    client
      .from('winners')
      .select('id, draw_id, tier, amount_awarded, currency, proof_status, verification_status, payout_status, paid_at, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100),
  ])
  throwIfError(drawResult.error)
  throwIfError(entryResult.error)
  throwIfError(winnerResult.error)

  const draws = drawResult.data
  const drawIds = draws
    .filter((draw) => draw.status === 'published')
    .map((draw) => draw.id)
  const relatedDrawIds = [
    ...new Set([
      ...entryResult.data.map((entry) => entry.draw_id),
      ...winnerResult.data.map((winner) => winner.draw_id),
    ]),
  ].filter((drawId) => !draws.some((draw) => draw.id === drawId))
  let relatedDraws = []
  if (relatedDrawIds.length) {
    const { data, error } = await client
      .from('draws')
      .select('id, period_start, period_end, status, published_at')
      .in('id', relatedDrawIds)
    throwIfError(error)
    relatedDraws = data
  }
  let prizePools = []
  if (drawIds.length) {
    const { data, error } = await client
      .from('prize_pools')
      .select('id, draw_id, tier, allocation_percentage, allocated_amount, rollover_amount, total_amount, currency')
      .in('draw_id', drawIds)
    throwIfError(error)
    prizePools = data
  }

  const winnerDrawIds = [...new Set(winnerResult.data.map((winner) => winner.draw_id))]
  let finalizedWinnerDraws = new Set()
  if (winnerDrawIds.length) {
    const { data, error } = await client.rpc('member_draw_winner_finalization', {
      p_draw_ids: winnerDrawIds,
    })
    throwIfError(error)
    finalizedWinnerDraws = new Set(
      data.filter((draw) => draw.finalized).map((draw) => draw.draw_id),
    )
  }

  const entriesByDraw = new Map()
  for (const entry of entryResult.data) {
    if (!entriesByDraw.has(entry.draw_id)) entriesByDraw.set(entry.draw_id, [])
    entriesByDraw.get(entry.draw_id).push(entry)
  }

  const eligibility = await Promise.all(
    draws
      .filter((draw) => ['scheduled', 'open'].includes(draw.status))
      .map(async (draw) => ({
        draw_id: draw.id,
        result: await getMyDrawEligibility(draw.id),
      })),
  )

  const allDrawsById = new Map([
    ...draws.map((draw) => [draw.id, draw]),
    ...relatedDraws.map((draw) => [draw.id, draw]),
  ])
  return {
    draws: draws.map((draw) => ({
      ...draw,
      prize_pools: prizePools.filter((pool) => pool.draw_id === draw.id),
      member_entries: entriesByDraw.get(draw.id) || [],
    })),
    entries: entryResult.data,
    winners: winnerResult.data
      .filter((winner) => allDrawsById.get(winner.draw_id)?.status === 'published')
      .map((winner) => ({
        ...winner,
        draw: allDrawsById.get(winner.draw_id),
        accountingFinalized: finalizedWinnerDraws.has(winner.draw_id),
      })),
    entryDraws: allDrawsById,
    eligibility: new Map(eligibility.map((item) => [item.draw_id, item.result])),
  }
}
