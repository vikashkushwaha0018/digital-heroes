const tierRates = [
  { tier: 'five_number', percentage: 40 },
  { tier: 'four_number', percentage: 35 },
  { tier: 'three_number', percentage: 25 },
]

function asSafeNumber(value, label) {
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error(`${label} must be a non-negative safe integer in minor units.`)
  }
  return number
}

function toMinorAmount(amount, label) {
  const number = Number(amount)
  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error(`${label} exceeds the supported integer range.`)
  }
  return number
}

export function allocateTierMinorUnits(totalMinor) {
  const total = BigInt(asSafeNumber(totalMinor, 'Pool total'))
  const baseShares = tierRates.map(({ tier, percentage }, priority) => {
    const numerator = total * BigInt(percentage)
    return {
      tier,
      base: numerator / 100n,
      remainder: numerator % 100n,
      priority,
    }
  })
  const remainderUnits = Number(total - baseShares.reduce((sum, share) => sum + share.base, 0n))
  const ranked = [...baseShares].sort((left, right) =>
    left.remainder === right.remainder
      ? left.priority - right.priority
      : left.remainder > right.remainder ? -1 : 1)
  const extraTiers = new Set(ranked.slice(0, remainderUnits).map(({ tier }) => tier))

  return Object.fromEntries(baseShares.map(({ tier, base }) => [
    tier,
    Number(base + (extraTiers.has(tier) ? 1n : 0n)),
  ]))
}

export function addMinorUnits(...values) {
  const amounts = values.map((value) => {
    const amount = Number(value)
    return Number.isSafeInteger(amount) && amount >= 0 ? BigInt(amount) : null
  })
  if (amounts.some((amount) => amount === null)) return null
  const total = amounts.reduce((sum, amount) => sum + amount, 0n)
  return total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : null
}

export function calculatePrizePoolAccounting({
  fundingPercentage,
  payments = [],
  openingRollovers = {},
  winners = [],
  drawPublished = false,
}) {
  if (fundingPercentage == null) {
    return { configured: false, snapshots: [] }
  }
  const percentage = Number(fundingPercentage)
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100 ||
    Number(percentage.toFixed(2)) !== percentage) {
    throw new Error('Funding percentage must be between 0 and 100 with up to two decimals.')
  }

  const paymentsById = new Map()
  for (const payment of payments) {
    if (!payment.paymentId || !/^[A-Z]{3}$/.test(payment.currency || '')) {
      throw new Error('Each payment needs a provider payment ID and ISO currency code.')
    }
    const amountMinor = asSafeNumber(payment.amountMinor, 'Payment amount')
    const normalized = {
      ...payment,
      amountMinor,
      refundStatus: payment.refundStatus || (Number(payment.refundedMinor || 0) > 0 ? 'processed' : 'none'),
    }
    const existing = paymentsById.get(payment.paymentId)
    if (existing && (
      existing.amountMinor !== normalized.amountMinor ||
      existing.currency !== normalized.currency ||
      existing.verified !== normalized.verified ||
      existing.status !== normalized.status ||
      existing.mode !== normalized.mode ||
      Number(existing.refundedMinor || 0) !== Number(normalized.refundedMinor || 0) ||
      existing.refundStatus !== normalized.refundStatus
    )) {
      throw new Error('Duplicate payment ID has conflicting accounting details.')
    }
    paymentsById.set(payment.paymentId, normalized)
  }

  const currencySet = new Set([
    ...[...paymentsById.values()].map((payment) => payment.currency),
    ...Object.keys(openingRollovers),
  ])
  const winnerVerificationComplete = winners.every((winner) =>
    ['approved', 'rejected'].includes(winner.verificationStatus))
  const snapshots = [...currencySet].sort().map((currency) => {
    const currencyPayments = [...paymentsById.values()].filter((payment) => payment.currency === currency)
    const eligiblePayments = currencyPayments
      .filter((payment) =>
      payment.verified === true &&
      payment.status === 'captured' &&
      payment.mode === 'live' &&
      payment.refundStatus !== 'pending')
      .map((payment) => {
        const processedRefundMinor = asSafeNumber(payment.refundedMinor || 0, 'Refund amount')
        if (processedRefundMinor > payment.amountMinor) {
          throw new Error('Refund amount cannot exceed the captured payment.')
        }
        return { ...payment, netAmountMinor: payment.amountMinor - processedRefundMinor }
      })
      .filter((payment) => payment.netAmountMinor > 0)
    const revenueMinor = eligiblePayments.reduce((total, payment) => total + payment.netAmountMinor, 0)
    if (!Number.isSafeInteger(revenueMinor)) throw new Error('Revenue total exceeds the supported integer range.')

    const fundingBasisPoints = BigInt(Math.round(percentage * 100))
    const fundingMinor = Number((BigInt(revenueMinor) * fundingBasisPoints + 5000n) / 10000n)
    const allocations = allocateTierMinorUnits(fundingMinor)
    const openingRolloverMinor = asSafeNumber(openingRollovers[currency] || 0, 'Opening rollover')
    const tierAmounts = {
      five_number: asSafeNumber(allocations.five_number + openingRolloverMinor, 'Five-number distributable amount'),
      four_number: allocations.four_number,
      three_number: allocations.three_number,
    }
    const currencyWinners = winners.filter((winner) => winner.currency === currency)
    const outcomeFinalized = drawPublished === true && winnerVerificationComplete
    const verifiedWinners = (outcomeFinalized ? currencyWinners : []).filter((winner) =>
      winner.currency === currency && winner.verificationStatus === 'approved' &&
      Object.hasOwn(tierAmounts, winner.tier))
    const winnerAllocations = []

    for (const { tier } of tierRates) {
      const tierWinners = verifiedWinners
        .filter((winner) => winner.tier === tier)
        .sort((left, right) => left.id.localeCompare(right.id))
      const amount = BigInt(tierAmounts[tier])
      const base = tierWinners.length ? amount / BigInt(tierWinners.length) : 0n
      const remainder = tierWinners.length ? Number(amount % BigInt(tierWinners.length)) : 0
      tierWinners.forEach((winner, index) => {
        winnerAllocations.push({
          winnerId: winner.id,
          tier,
          amountMinor: Number(base + (index < remainder ? 1n : 0n)),
        })
      })
    }

    const winnerCount = (tier) => verifiedWinners.filter((winner) => winner.tier === tier).length
    const tierDetails = tierRates.map(({ tier, percentage: tierPercentage }) => {
      const count = winnerCount(tier)
      const paidMinor = verifiedWinners
        .filter((winner) => winner.tier === tier && winner.payoutStatus === 'paid' && winner.paidAt)
        .reduce((total, winner) => total + toMinorAmount(winner.amountMinor, 'Paid amount'), 0)
      if (!Number.isSafeInteger(paidMinor)) throw new Error('Recorded payout total exceeds the supported integer range.')
      return {
        tier,
        allocationPercentage: tierPercentage,
        allocationMinor: allocations[tier],
        distributableMinor: tierAmounts[tier],
        verifiedWinnerCount: outcomeFinalized ? count : null,
        paidMinor: outcomeFinalized ? paidMinor : null,
        unclaimedMinor: outcomeFinalized ? count ? 0 : tierAmounts[tier] : null,
      }
    })
    const paidOutMinor = tierDetails.reduce((sum, tier) => sum + (tier.paidMinor || 0), 0)
    if (!Number.isSafeInteger(paidOutMinor)) throw new Error('Recorded payout total exceeds the supported integer range.')

    return {
      currency,
      paymentCount: eligiblePayments.length,
      refundedPaymentCount: currencyPayments.filter((payment) =>
        asSafeNumber(payment.refundedMinor || 0, 'Refund amount') > 0 ||
        payment.refundStatus === 'pending').length,
      excludedNonLivePaymentCount: currencyPayments.filter((payment) => payment.mode !== 'live').length,
      revenueMinor,
      fundingMinor,
      openingRolloverMinor,
      tierDetails,
      winnerAllocations,
      paidOutMinor,
      outcomeFinalized,
      closingRolloverMinor: outcomeFinalized
        ? winnerCount('five_number') === 0 ? tierAmounts.five_number : 0
        : null,
      unclaimedLowerTiersMinor: outcomeFinalized
        ? tierDetails
          .filter((tier) => tier.tier !== 'five_number')
          .reduce((sum, tier) => sum + tier.unclaimedMinor, 0)
        : null,
    }
  })

  return { configured: true, fundingPercentage: percentage, snapshots }
}
