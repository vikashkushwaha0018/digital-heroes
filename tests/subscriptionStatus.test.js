import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getEffectiveSubscriptionStatus,
  selectSubscriptionAt,
  subscriptionQualifiesAt,
} from '../src/utils/subscriptionStatus.js'

const now = Date.parse('2026-10-22T00:00:00.000Z')
const active = (overrides = {}) => ({
  id: 'subscription',
  status: 'active',
  current_period_start: '2026-10-01T00:00:00.000Z',
  current_period_end: '2026-11-01T00:00:00.000Z',
  created_at: '2026-10-01T00:00:00.000Z',
  ...overrides,
})

test('returns none when the member has no subscription', () => {
  assert.equal(getEffectiveSubscriptionStatus(null, now), 'none')
})

test('keeps an active subscription whose period contains now', () => {
  assert.equal(
    getEffectiveSubscriptionStatus({
      status: 'active',
      current_period_start: '2026-10-01T00:00:00.000Z',
      current_period_end: '2026-11-01T00:00:00.000Z',
    }, now),
    'active',
  )
})

test('derives expired status when an active record period has ended', () => {
  assert.equal(
    getEffectiveSubscriptionStatus({
      status: 'active',
      current_period_start: '2026-09-01T00:00:00.000Z',
      current_period_end: '2026-10-01T00:00:00.000Z',
    }, now),
    'expired',
  )
})

test('does not treat a future active period as active yet', () => {
  assert.equal(
    getEffectiveSubscriptionStatus({
      status: 'active',
      current_period_start: '2026-11-01T00:00:00.000Z',
      current_period_end: '2026-12-01T00:00:00.000Z',
    }, now),
    'pending',
  )
})

test('preserves canceled and past-due database states', () => {
  assert.equal(getEffectiveSubscriptionStatus({ status: 'canceled' }, now), 'canceled')
  assert.equal(getEffectiveSubscriptionStatus({ status: 'past_due' }, now), 'past_due')
})

test('chooses the newest relevant cancellation rather than an older active row', () => {
  const older = active({ id: 'active-old', created_at: '2026-10-01T00:00:00.000Z' })
  const newer = active({
    id: 'canceled-new',
    status: 'canceled',
    created_at: '2026-10-15T00:00:00.000Z',
  })
  const chosen = selectSubscriptionAt([older, newer], now)
  assert.equal(chosen.id, 'canceled-new')
  assert.equal(subscriptionQualifiesAt(chosen, now), false)
})

test('a newer expired period is not overridden by an older overlapping active period', () => {
  const older = active({
    id: 'active-long',
    current_period_start: '2026-01-01T00:00:00.000Z',
    current_period_end: '2026-12-01T00:00:00.000Z',
  })
  const newer = active({
    id: 'expired-new',
    status: 'expired',
    current_period_start: '2026-10-01T00:00:00.000Z',
    current_period_end: '2026-10-10T00:00:00.000Z',
    created_at: '2026-10-01T00:00:00.000Z',
  })
  const chosen = selectSubscriptionAt([older, newer], now)
  assert.equal(chosen.id, 'expired-new')
  assert.equal(subscriptionQualifiesAt(chosen, now), false)
})

test('does not let a future subscription replace a currently relevant active period', () => {
  const current = active({ id: 'current' })
  const future = active({
    id: 'future',
    current_period_start: '2026-11-01T00:00:00.000Z',
    current_period_end: '2026-12-01T00:00:00.000Z',
    created_at: '2026-10-21T00:00:00.000Z',
  })
  const chosen = selectSubscriptionAt([future, current], now)
  assert.equal(chosen.id, 'current')
  assert.equal(subscriptionQualifiesAt(chosen, now), true)
  assert.equal(getEffectiveSubscriptionStatus(future, now), 'pending')
})

test('selects the earliest future period when no period has started', () => {
  const later = active({
    id: 'later',
    current_period_start: '2027-01-01T00:00:00.000Z',
    current_period_end: '2027-02-01T00:00:00.000Z',
  })
  const sooner = active({
    id: 'sooner',
    current_period_start: '2026-11-01T00:00:00.000Z',
    current_period_end: '2026-12-01T00:00:00.000Z',
  })
  const undated = active({
    id: 'undated',
    current_period_start: null,
    current_period_end: null,
    created_at: '2026-10-22T00:00:00.000Z',
  })
  assert.equal(selectSubscriptionAt([later, undated, sooner], now).id, 'sooner')
  assert.equal(selectSubscriptionAt([undated], now).id, 'undated')
})

test('rejects missing, inverted, and zero-length billing periods', () => {
  for (const invalid of [
    active({ current_period_start: null }),
    active({ current_period_end: null }),
    active({
      current_period_start: '2026-11-01T00:00:00.000Z',
      current_period_end: '2026-10-01T00:00:00.000Z',
    }),
    active({
      current_period_start: '2026-10-22T00:00:00.000Z',
      current_period_end: '2026-10-22T00:00:00.000Z',
    }),
  ]) {
    assert.equal(subscriptionQualifiesAt(invalid, now), false)
    assert.equal(getEffectiveSubscriptionStatus(invalid, now), 'invalid_period')
  }
})

test('the count model and per-draw eligibility use the same qualification predicate', () => {
  const recordsByUser = [
    [active({ id: 'a' })],
    [],
    [active({ id: 'expired', current_period_end: '2026-10-01T00:00:00.000Z' })],
    [active({ id: 'cancelled', status: 'canceled' })],
    [active({ id: 'future', current_period_start: '2026-11-01T00:00:00.000Z' })],
    [active({ id: 'invalid', current_period_end: null })],
  ]
  const drawInstant = now
  const eligibility = recordsByUser.map((records) => {
    const chosen = selectSubscriptionAt(records, drawInstant)
    return subscriptionQualifiesAt(chosen, drawInstant)
  })
  const activeSubscriberCount = recordsByUser.filter((records) => {
    const chosen = selectSubscriptionAt(records, now)
    return subscriptionQualifiesAt(chosen, now)
  }).length

  assert.deepEqual(eligibility, [true, false, false, false, false, false])
  assert.equal(activeSubscriberCount, eligibility.filter(Boolean).length)
})

test('a newer active period wins over an older active period', () => {
  const older = active({
    id: 'old',
    current_period_start: '2026-09-01T00:00:00.000Z',
    current_period_end: '2026-11-01T00:00:00.000Z',
  })
  const newer = active({
    id: 'new',
    current_period_start: '2026-10-01T00:00:00.000Z',
    current_period_end: '2026-11-15T00:00:00.000Z',
    created_at: '2026-10-01T00:00:00.000Z',
  })
  assert.equal(selectSubscriptionAt([older, newer], now).id, 'new')
})
