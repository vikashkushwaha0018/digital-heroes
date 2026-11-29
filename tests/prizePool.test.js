import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  addMinorUnits,
  allocateTierMinorUnits,
  calculatePrizePoolAccounting,
} from '../src/utils/prizePool.js'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

const paid = (paymentId, overrides = {}) => ({
  paymentId,
  amountMinor: 10001,
  currency: 'INR',
  verified: true,
  status: 'captured',
  mode: 'live',
  refundedMinor: 0,
  ...overrides,
})

test('tier allocation uses the 40/35/25 PRD split and exact minor-unit totals', () => {
  assert.deepEqual(allocateTierMinorUnits(101), {
    five_number: 41,
    four_number: 35,
    three_number: 25,
  })
  for (let total = 0; total < 1000; total += 1) {
    const tiers = allocateTierMinorUnits(total)
    assert.equal(Object.values(tiers).reduce((sum, value) => sum + value, 0), total)
  }
})

test('period total includes opening rollover once, separately from contribution', () => {
  assert.equal(addMinorUnits(1000, 250), 1250)
  assert.equal(addMinorUnits(Number.MAX_SAFE_INTEGER, 1), null)
  assert.equal(addMinorUnits(1000, Number.NaN), null)
})

test('missing funding configuration produces no amount, while zero funding is explicit', () => {
  assert.deepEqual(calculatePrizePoolAccounting({ fundingPercentage: null }), {
    configured: false,
    snapshots: [],
  })
  const zero = calculatePrizePoolAccounting({ fundingPercentage: 0, payments: [paid('p1')] })
  assert.equal(zero.configured, true)
  assert.equal(zero.snapshots[0].revenueMinor, 10001)
  assert.equal(zero.snapshots[0].fundingMinor, 0)
  assert.equal(zero.snapshots[0].tierDetails.reduce((sum, tier) => sum + tier.allocationMinor, 0), 0)
})

test('only unique verified live captures fund the pool, net of completed partial refunds', () => {
  const result = calculatePrizePoolAccounting({
    fundingPercentage: 10,
    payments: [
      paid('captured-1'),
      paid('captured-1'),
      paid('pending', { status: 'pending' }),
      paid('failed', { status: 'failed' }),
      paid('unverified', { verified: false }),
      paid('partial-refund', { amountMinor: 10000, refundedMinor: 2500 }),
      paid('full-refund', { amountMinor: 10000, refundedMinor: 10000 }),
      paid('refund-pending', { refundStatus: 'pending' }),
      paid('refund-failed', { refundStatus: 'failed' }),
      paid('test', { mode: 'test' }),
      paid('unknown', { mode: 'unknown' }),
    ],
  })
  const snapshot = result.snapshots[0]
  assert.equal(snapshot.paymentCount, 3)
  assert.equal(snapshot.revenueMinor, 27502)
  assert.equal(snapshot.fundingMinor, 2750)
  assert.equal(snapshot.refundedPaymentCount, 3)
  assert.equal(snapshot.excludedNonLivePaymentCount, 2)
})

test('conflicting duplicate payment IDs fail rather than double count', () => {
  assert.throws(() => calculatePrizePoolAccounting({
    fundingPercentage: 10,
    payments: [paid('same'), paid('same', { amountMinor: 20000 })],
  }), /conflicting accounting details/)
})

test('duplicate webhook payment records count once and partial refunds reduce eligible revenue', () => {
  const snapshot = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [
      paid('duplicate'),
      paid('duplicate'),
      paid('partial-refund', { amountMinor: 10000, refundedMinor: 2500 }),
    ],
  }).snapshots[0]
  assert.equal(snapshot.paymentCount, 2)
  assert.equal(snapshot.revenueMinor, 17501)
  assert.equal(snapshot.refundedPaymentCount, 1)
})

test('pending refunds temporarily exclude a payment and full completed refunds contribute zero', () => {
  const snapshot = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [
      paid('full', { amountMinor: 5000, refundedMinor: 5000 }),
      paid('pending-refund', { amountMinor: 7000, refundedMinor: 1000, refundStatus: 'pending' }),
      paid('failed-refund', { amountMinor: 3000, refundStatus: 'failed' }),
    ],
  }).snapshots[0]
  assert.equal(snapshot.paymentCount, 1)
  assert.equal(snapshot.revenueMinor, 3000)
  assert.equal(snapshot.refundedPaymentCount, 2)
})

test('refunds larger than the captured payment are rejected', () => {
  assert.throws(() => calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [paid('invalid-refund', { refundedMinor: 10002 })],
  }), /Refund amount cannot exceed the captured payment/)
})

test('different currencies produce independent pools without conversion', () => {
  const result = calculatePrizePoolAccounting({
    fundingPercentage: 25,
    payments: [paid('inr'), paid('usd', { currency: 'USD', amountMinor: 20000 })],
  })
  assert.deepEqual(result.snapshots.map(({ currency }) => currency), ['INR', 'USD'])
  assert.deepEqual(result.snapshots.map(({ fundingMinor }) => fundingMinor), [2500, 5000])
})

test('multiple verified winners split a tier exactly and recorded payouts are distinct', () => {
  const result = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [paid('payment', { amountMinor: 100 })],
    drawPublished: true,
    winners: [
      { id: 'winner-c', tier: 'five_number', currency: 'INR', verificationStatus: 'approved', payoutStatus: 'paid', paidAt: '2026-10-23', amountMinor: 15 },
      { id: 'winner-a', tier: 'five_number', currency: 'INR', verificationStatus: 'approved' },
      { id: 'winner-b', tier: 'five_number', currency: 'INR', verificationStatus: 'approved' },
    ],
  })
  const snapshot = result.snapshots[0]
  assert.deepEqual(snapshot.winnerAllocations, [
    { winnerId: 'winner-a', tier: 'five_number', amountMinor: 14 },
    { winnerId: 'winner-b', tier: 'five_number', amountMinor: 13 },
    { winnerId: 'winner-c', tier: 'five_number', amountMinor: 13 },
  ])
  assert.equal(snapshot.tierDetails[0].paidMinor, 15)
  assert.equal(snapshot.paidOutMinor, 15)
})

test('unclaimed five-number funds roll over, but lower tiers remain unclaimed', () => {
  const snapshot = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [paid('payment', { amountMinor: 100 })],
    openingRollovers: { INR: 7 },
    drawPublished: true,
    winners: [{ id: 'four', tier: 'four_number', currency: 'INR', verificationStatus: 'approved' }],
  }).snapshots[0]
  assert.equal(snapshot.openingRolloverMinor, 7)
  assert.equal(snapshot.closingRolloverMinor, 47)
  assert.equal(snapshot.unclaimedLowerTiersMinor, 25)
  assert.equal(snapshot.tierDetails.find((tier) => tier.tier === 'four_number').unclaimedMinor, 0)
  assert.equal(snapshot.tierDetails.find((tier) => tier.tier === 'three_number').unclaimedMinor, 25)
})

test('no verified winners rolls the five tier only and records lower-tier unclaimed value', () => {
  const snapshot = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [paid('payment', { amountMinor: 100 })],
    drawPublished: true,
  }).snapshots[0]
  assert.equal(snapshot.closingRolloverMinor, 40)
  assert.equal(snapshot.unclaimedLowerTiersMinor, 60)
  assert.equal(snapshot.tierDetails.find((tier) => tier.tier === 'four_number').unclaimedMinor, 35)
  assert.equal(snapshot.tierDetails.find((tier) => tier.tier === 'three_number').unclaimedMinor, 25)
})

test('unpublished draws do not treat an absent winner list as a confirmed rollover', () => {
  const snapshot = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [paid('payment', { amountMinor: 100 })],
  }).snapshots[0]
  assert.equal(snapshot.outcomeFinalized, false)
  assert.equal(snapshot.closingRolloverMinor, null)
  assert.equal(snapshot.tierDetails[0].verifiedWinnerCount, null)
  assert.deepEqual(snapshot.winnerAllocations, [])
})

test('published calculations remain unfinalized while any winner verification is pending', () => {
  const snapshot = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [paid('payment', { amountMinor: 100 })],
    drawPublished: true,
    winners: [
      { id: 'approved', tier: 'five_number', currency: 'INR', verificationStatus: 'approved' },
      { id: 'pending', tier: 'five_number', currency: 'INR', verificationStatus: 'pending' },
    ],
  }).snapshots[0]
  assert.equal(snapshot.outcomeFinalized, false)
  assert.equal(snapshot.closingRolloverMinor, null)
  assert.deepEqual(snapshot.winnerAllocations, [])
})

test('approved and rejected winners finalize only after publication', () => {
  const snapshot = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [paid('payment', { amountMinor: 100 })],
    drawPublished: true,
    winners: [
      { id: 'approved', tier: 'five_number', currency: 'INR', verificationStatus: 'approved' },
      { id: 'rejected', tier: 'five_number', currency: 'INR', verificationStatus: 'rejected' },
    ],
  }).snapshots[0]
  assert.equal(snapshot.outcomeFinalized, true)
  assert.equal(snapshot.closingRolloverMinor, 0)
  assert.deepEqual(snapshot.winnerAllocations, [
    { winnerId: 'approved', tier: 'five_number', amountMinor: 40 },
  ])
})

test('pending winner verification in another currency keeps every pool provisional', () => {
  const result = calculatePrizePoolAccounting({
    fundingPercentage: 100,
    payments: [paid('inr', { currency: 'INR', amountMinor: 100 })],
    drawPublished: true,
    winners: [
      { id: 'inr-approved', tier: 'five_number', currency: 'INR', verificationStatus: 'approved' },
      { id: 'usd-pending', tier: 'five_number', currency: 'USD', verificationStatus: 'pending' },
    ],
  })
  assert.equal(result.snapshots[0].outcomeFinalized, false)
  assert.equal(result.snapshots[0].closingRolloverMinor, null)
  assert.deepEqual(result.snapshots[0].winnerAllocations, [])
})

test('pool accounting configuration and payment ledger are server-authorized and not directly writable', async () => {
  const migration = await read('supabase/migrations/20261023020000_verified_prize_pool_accounting.sql')
  const billingMigration = await read('supabase/migrations/20261022210000_razorpay_billing.sql')
  const webhook = await read('supabase/functions/razorpay-webhook/index.js')
  const adminService = await read('src/services/adminService.js')
  const adminPage = await read('src/pages/admin/AdminDrawsPage.jsx')
  const winnersPage = await read('src/pages/admin/AdminWinnersPage.jsx')
  assert.match(migration, /values \(1, 10, null\)/)
  assert.match(migration, /values \(null, 10, null, 'migration_seed'\)/)
  assert.match(migration, /create table public\.prize_pool_funding_audit/)
  assert.match(migration, /revoke all on public\.prize_pool_funding_audit from public, anon, authenticated/)
  assert.match(migration, /create trigger prize_pool_funding_audit_immutable/)
  assert.match(migration, /insert into public\.prize_pool_funding_audit[\s\S]*?'admin_rpc'/)
  assert.match(migration, /create function public\.admin_get_prize_pool_funding_audit\(\)[\s\S]*?if not public\.is_admin\(\) then/)
  assert.match(migration, /create function public\.admin_get_prize_pool_funding_audit\(\)\s+returns table \(\s+id bigint,\s+previous_percentage numeric\(5, 2\),\s+new_percentage numeric\(5, 2\),\s+changed_at timestamptz,\s+changed_by uuid,\s+change_source text\s+\)/)
  assert.match(adminService, /\.rpc\('admin_get_prize_pool_funding_audit'\)/)
  assert.match(migration, /revoke all on function public\.admin_get_prize_pool_funding_audit\(\)\s+from public, anon/)
  assert.match(migration, /grant execute on function public\.admin_get_prize_pool_funding_audit\(\)\s+to authenticated/)
  assert.match(migration, /create function public\.admin_get_prize_pool_funding_audit\(\)[\s\S]*?if not public\.is_admin\(\) then[\s\S]*?Administrator access required/)
  assert.match(migration, /notify pgrst, 'reload schema';/)
  assert.match(adminPage, /getPrizePoolFundingAudit/)
  assert.match(adminPage, /Recent configuration history/)
  assert.match(migration, /if not public\.is_admin\(\) then[\s\S]*?Administrator access required/)
  assert.match(migration, /coalesce\(auth\.role\(\), ''\) <> 'service_role'/)
  assert.match(migration, /revoke all on public\.razorpay_verified_payments from public, anon, authenticated/)
  assert.match(migration, /revoke insert, update, delete on public\.prize_pools from authenticated/)
  assert.match(migration, /grant execute on function public\.record_razorpay_pool_payment[\s\S]*?to service_role/)
  assert.match(webhook, /process_razorpay_webhook_with_pool_accounting/)
  assert.doesNotMatch(webhook, /process_razorpay_webhook\(/)
  assert.doesNotMatch(webhook, /record_razorpay_pool_payment/)
  assert.match(migration, /grant execute on function public\.process_razorpay_webhook_with_pool_accounting[\s\S]*?to service_role/)
  assert.match(migration, /event_result := public\.process_razorpay_webhook[\s\S]*?accounting_result := public\.record_razorpay_pool_payment/)
  assert.match(billingMigration, /on conflict \(provider_event_id\) do nothing[\s\S]*?if inserted_event_id is null then[\s\S]*?'duplicate', true/)
  assert.match(migration, /amount_minor::numeric <> subscription_row\.amount \* 100/)
  assert.match(migration, /payment_entity ->> 'currency' is distinct from subscription_row\.currency/)
  assert.match(migration, /existing_payment\.currency <> refund_entity ->> 'currency'/)
  assert.match(migration, /payment_entity ->> 'status' is distinct from 'captured'/)
  assert.match(migration, /subscription_entity ->> 'plan_id' is distinct from subscription_row\.provider_plan_id/)
  assert.match(migration, /if event_result ->> 'duplicate' = 'true' then\s+return event_result/)
  assert.match(webhook, /verifyWebhookSignature/)
  assert.match(webhook, /body: rawBody/)
  assert.match(winnersPage, /Payouts paused/)
  assert.doesNotMatch(winnersPage, /Mark paid/)
  assert.match(migration, /Winner payouts are paused pending approved draw publication and accounting/)
  assert.match(webhook, /keyId\.startsWith\('rzp_live_'\)/)
  assert.match(webhook, /keyId\.startsWith\('rzp_test_'\)/)
  for (const functionName of [
    'admin_set_prize_pool_funding_percentage',
    'admin_get_prize_pool_funding_percentage',
    'admin_get_prize_pool_funding_audit',
    'admin_get_draw_prize_pool_snapshot',
    'admin_calculate_draw_prize_pool',
  ]) {
    const definition = migration.split(`create function public.${functionName}`)[1]
    assert.match(definition, /if not public\.is_admin\(\) then/)
  }
  assert.doesNotMatch(adminService, /\.from\('prize_pools'\)\.update/)
  assert.match(adminService, /\.rpc\('admin_calculate_draw_prize_pool'/)
})

test('pool snapshots retain payment and rollover source references and do not unpause draws', async () => {
  const migration = await read('supabase/migrations/20261023020000_verified_prize_pool_accounting.sql')
  const pause = await read('supabase/migrations/20261023010000_pause_direct_draw_publication.sql')
  assert.match(migration, /source_payment_ids jsonb/)
  assert.match(migration, /opening_rollover_source_run_id uuid/)
  assert.match(migration, /pg_advisory_xact_lock/)
  assert.match(migration, /lock table public\.razorpay_verified_payments, public\.razorpay_verified_refunds,[\s\S]*?public\.winners\s+in share mode/)
  assert.match(migration, /previous_draw\.period_start < draw_row\.period_start[\s\S]*?order by previous_draw\.period_start desc\s+limit 1/)
  assert.match(migration, /opening_rollover := 0;\s+rollover_source_run_id := null/)
  assert.match(migration, /Finalize the previous eligible draw before carrying its jackpot rollover/)
  assert.match(migration, /provider_event_id text not null unique references public\.razorpay_webhook_events/)
  assert.match(migration, /when excluded\.status = 'processed'[\s\S]*?or public\.razorpay_verified_refunds\.status = 'processed'[\s\S]*?then 'processed'/)
  assert.match(migration, /when excluded\.status = 'failed'[\s\S]*?or public\.razorpay_verified_refunds\.status = 'failed'[\s\S]*?then 'failed'/)
  assert.match(migration, /draw_row\.status = 'published'/)
  assert.match(migration, /refunds\.status = 'pending'/)
  assert.match(migration, /payments\.amount_minor - coalesce\([\s\S]*?refunds\.status = 'processed'/)
  assert.match(migration, /Recorded refunds exceed the captured payment amount/)
  assert.match(migration, /revoke insert, update, delete on public\.winners from authenticated/)
  assert.match(migration, /record_winner_payout[\s\S]*?Winner payouts are paused pending approved draw publication and accounting/)
  assert.match(migration, /provider_payment_id text primary key/)
  assert.match(migration, /on conflict \(provider_payment_id\) do nothing/)
  assert.match(migration, /Published draw funding inputs changed or lack a pre-publication snapshot/)
  assert.match(migration, /if draw_row\.status <> 'published' then[\s\S]*?insert into public\.prize_pools/)
  assert.match(pause, /Draw publication is disabled until product rules are approved/)
})

test('published recalculation requires unchanged verified sources and final winner verification', async () => {
  const migration = await read('supabase/migrations/20261023020000_verified_prize_pool_accounting.sql')
  const adminPage = await read('src/pages/admin/AdminDrawsPage.jsx')
  assert.match(migration, /if draw_row\.status = 'published' then[\s\S]*?existing_pool_run\.source_payment_details is distinct from source_payment_details/)
  assert.match(migration, /outcome_is_final := draw_row\.status = 'published'[\s\S]*?verification_status = 'pending'/)
  assert.match(migration, /where winners\.draw_id = p_draw_id\s+and winners\.verification_status = 'pending'/)
  assert.match(migration, /source_winner_snapshot jsonb/)
  assert.match(migration, /source_winner_snapshot,\s*tier_details,\s*winner_allocations/)
  assert.match(migration, /if draw_row\.status <> 'published' then[\s\S]*?insert into public\.prize_pools/)
  assert.match(adminPage, /snapshot\.outcome_finalized \? moneyFromMinor\(snapshot\.paid_out_minor[\s\S]*?: 'Pending winner verification'/)
})
