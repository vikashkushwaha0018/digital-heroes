import { supabase } from './supabaseClient.js'
import { validateScoreInput } from '../utils/scoreValidation.js'

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add the project URL and public key to .env.local.')
  }
  return supabase
}

function throwScoreError(error) {
  if (!error) return
  if (error.code === '23505') {
    throw new Error('You already have a score recorded for that date. Edit the existing score instead.')
  }
  throw new Error(error.message || 'Unable to save your golf score. Please try again.')
}

export async function listMyScores(userId) {
  const client = requireClient()
  if (!userId) throw new Error('Sign in to view your golf scores.')

  const { data, error } = await client
    .from('scores')
    .select('id, score_date, stableford_points, created_at')
    .eq('user_id', userId)
    .order('score_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(5)

  throwScoreError(error)
  return data
}

export async function saveMyScore(userId, score) {
  const client = requireClient()
  if (!userId) throw new Error('Your session has expired. Sign in again to save a score.')

  const validationError = validateScoreInput(score)
  if (validationError) throw new Error(validationError)

  const points = Number(score.score)
  const payload = {
    score_date: score.scoreDate,
    stableford_points: points,
  }

  if (score.id) {
    const { data, error } = await client
      .from('scores')
      .update(payload)
      .eq('id', score.id)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle()

    throwScoreError(error)
    if (!data) throw new Error('This score could not be found in your account.')
    const retainedScores = await listMyScores(userId)
    if (!retainedScores.some((retainedScore) => retainedScore.id === score.id)) {
      throw new Error(
        'This edited date is older than your five retained scores, so the score was not kept.',
      )
    }
    return data.id
  }

  const { error } = await client.from('scores').insert(payload)
  throwScoreError(error)

  const { data, error: readError } = await client
    .from('scores')
    .select('id')
    .eq('user_id', userId)
    .eq('score_date', score.scoreDate)
    .eq('stableford_points', points)
    .maybeSingle()

  throwScoreError(readError)
  if (!data) {
    throw new Error(
      'This round date is older than your five retained scores, so it was not kept. Submit one of your latest five rounds.',
    )
  }
  return data.id
}
