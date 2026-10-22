export function getEffectiveSubscriptionStatus(subscription, now = Date.now()) {
  if (!subscription) return 'none'
  if (subscription.status !== 'active') return subscription.status

  const periodStart = subscription.current_period_start
    ? Date.parse(subscription.current_period_start)
    : null
  const periodEnd = subscription.current_period_end
    ? Date.parse(subscription.current_period_end)
    : null
  if (
    !Number.isFinite(periodStart) ||
    !Number.isFinite(periodEnd) ||
    periodEnd <= periodStart
  ) return 'invalid_period'
  if (periodStart > now) return 'pending'
  if (periodEnd < now) return 'expired'
  return 'active'
}

export function selectSubscriptionAt(subscriptions, at = Date.now()) {
  const eligibleForSelection = subscriptions
    .filter((subscription) => {
      if (!subscription.current_period_start) return false
      const start = Date.parse(subscription.current_period_start)
      return Number.isFinite(start) && start <= at
    })
    .sort((first, second) => {
      const firstStart = Date.parse(first.current_period_start)
      const secondStart = Date.parse(second.current_period_start)
      if (firstStart !== secondStart) return secondStart - firstStart
      const createdDifference =
        Date.parse(second.created_at || 0) - Date.parse(first.created_at || 0)
      if (createdDifference) return createdDifference
      return String(second.id || '').localeCompare(String(first.id || ''))
    })

  if (eligibleForSelection.length) return eligibleForSelection[0]
  const future = [...subscriptions]
    .filter((subscription) => subscription.current_period_start)
    .sort((first, second) => {
      const startDifference =
        Date.parse(first.current_period_start) - Date.parse(second.current_period_start)
      if (startDifference) return startDifference
      return Date.parse(second.created_at || 0) - Date.parse(first.created_at || 0)
    })[0] || null
  if (future) return future
  return [...subscriptions]
    .filter((subscription) => !subscription.current_period_start)
    .sort((first, second) => {
      const createdDifference =
        Date.parse(second.created_at || 0) - Date.parse(first.created_at || 0)
      if (createdDifference) return createdDifference
      return String(second.id || '').localeCompare(String(first.id || ''))
    })[0] || null
}

export function subscriptionQualifiesAt(subscription, at) {
  if (!subscription || subscription.status !== 'active') return false
  const start = subscription.current_period_start
    ? Date.parse(subscription.current_period_start)
    : Number.NaN
  const end = subscription.current_period_end
    ? Date.parse(subscription.current_period_end)
    : Number.NaN
  return Number.isFinite(start) && Number.isFinite(end) && end > start && start <= at && end >= at
}
