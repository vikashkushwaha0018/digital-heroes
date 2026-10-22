import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  isDiscountedYearlyPlan,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from '../supabase/functions/_shared/razorpay.js'
import { subscriptionQualifiesAt } from '../src/utils/subscriptionStatus.js'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

test('checkout signature accepts the provider HMAC and rejects tampered inputs', async () => {
  const secret = 'test-secret'
  const paymentId = 'pay_test_123'
  const subscriptionId = 'sub_test_456'
  const signature = createHmac('sha256', secret)
    .update(`${paymentId}|${subscriptionId}`)
    .digest('hex')

  assert.equal(
    await verifyCheckoutSignature({ paymentId, subscriptionId, signature, secret }),
    true,
  )
  assert.equal(
    await verifyCheckoutSignature({ paymentId, subscriptionId: 'sub_other', signature, secret }),
    false,
  )
  assert.equal(
    await verifyCheckoutSignature({ paymentId, subscriptionId, signature: 'not-a-signature', secret }),
    false,
  )
})

test('webhook signature validates the exact raw request body', async () => {
  const secret = 'webhook-test-secret'
  const body = '{"event":"subscription.charged","created_at":1792627200}'
  const signature = createHmac('sha256', secret).update(body).digest('hex')

  assert.equal(await verifyWebhookSignature({ body, signature, secret }), true)
  assert.equal(await verifyWebhookSignature({ body: `${body} `, signature, secret }), false)
  assert.equal(await verifyWebhookSignature({ body, signature, secret: '' }), false)
})

test('yearly checkout requires a lower price than twelve monthly payments', () => {
  const monthly = { amountMinor: 10000, currency: 'INR' }
  assert.equal(isDiscountedYearlyPlan(
    { amountMinor: 110000, currency: 'INR' },
    monthly,
  ), true)
  assert.equal(isDiscountedYearlyPlan(
    { amountMinor: 120000, currency: 'INR' },
    monthly,
  ), false)
  assert.equal(isDiscountedYearlyPlan(
    { amountMinor: 1000, currency: 'USD' },
    monthly,
  ), false)
  assert.equal(isDiscountedYearlyPlan(null, monthly), false)
})

test('webhook database processing is transactional and deduplicates events and captured payments', async () => {
  const migration = await read('supabase/migrations/20261022210000_razorpay_billing.sql')
  const schema = await read('supabase/migrations/20261021170000_initial_schema.sql')
  assert.match(migration, /provider_event_id text primary key/)
  assert.match(migration, /on conflict \(provider_event_id\) do nothing/)
  assert.match(migration, /coalesce\(p_payload ->> 'created_at', ''\) !~ '\^\[0-9\]\+\$'/)
  assert.match(migration, /payment_entity ->> 'status' is distinct from 'captured'/)
  assert.match(migration, /insert into public\.charity_contributions[\s\S]*?on conflict \(provider_payment_id\) where provider_payment_id is not null do nothing/)
  assert.match(schema, /create unique index charity_contributions_provider_payment_unique[\s\S]*?where provider_payment_id is not null/)
  assert.match(migration, /grant execute on function public\.process_razorpay_webhook\(text, text, jsonb\)\s+to service_role/)
  assert.match(migration, /coalesce\(auth\.role\(\), ''\) <> 'service_role'/)
})

test('failed payment webhooks mark the stored subscription past due without activating it', async () => {
  const migration = await read('supabase/migrations/20261022210000_razorpay_billing.sql')
  const billing = await read('supabase/functions/razorpay-billing/index.js')
  assert.match(migration, /when 'payment\.failed' then 'past_due'/)
  assert.match(migration, /when 'subscription\.cancelled' then 'canceled'/)
  assert.match(migration, /when 'subscription\.completed' then 'expired'/)
  assert.match(migration, /if p_event_type = 'subscription\.charged' then/)
  assert.match(migration, /payment_entity ->> 'status' is distinct from 'captured'/)
  assert.match(billing, /Checkout signature verified\. Membership activates only after Razorpay confirms the payment by webhook\./)
  assert.doesNotMatch(billing, /set status = 'active'/)
  assert.equal(subscriptionQualifiesAt({
    status: 'past_due',
    current_period_start: '2026-10-01T00:00:00.000Z',
    current_period_end: '2026-11-01T00:00:00.000Z',
  }, Date.parse('2026-10-22T00:00:00.000Z')), false)
})

test('checkout verifies authenticated ownership and cannot create member eligibility', async () => {
  const billing = await read('supabase/functions/razorpay-billing/index.js')
  const webhook = await read('supabase/functions/razorpay-webhook/index.js')
  const schema = await read('supabase/migrations/20261021170000_initial_schema.sql')
  assert.match(billing, /authClient\.auth\.getUser\(token\)/)
  assert.match(billing, /\.eq\('user_id', user\.id\)/)
  assert.match(billing, /admin_subscription_snapshot/)
  assert.match(billing, /status: 'pending'/)
  assert.doesNotMatch(billing, /body\.user_id|body\.status|body\.amount/)
  assert.match(webhook, /X-Razorpay-Signature/)
  assert.match(webhook, /process_razorpay_webhook/)
  assert.match(schema, /create policy subscriptions_select_own_or_admin/)
  assert.match(schema, /create policy subscriptions_admin_manage/)
  assert.doesNotMatch(billing, /draw_entries|is_member_eligible_for_draw/)
})

test('subscription page explains pending payment setup and disables unconfigured plans', async () => {
  const page = await read('src/pages/SubscriptionPage.jsx')
  const billing = await read('supabase/functions/razorpay-billing/index.js')

  assert.match(page, /Payment setup is pending\./)
  assert.match(page, /!plansLoading && !plans\.some\(\(plan\) => plan\.available\)/)
  assert.match(page, /const available = Boolean\(option\?\.available && charityReady && !active\)/)
  assert.match(page, /disabled={!available \|\| working}/)
  assert.match(billing, /available: false,[\s\S]*?Razorpay API credentials are not configured on the server\./)
  assert.match(billing, /subscription option is unavailable until its approved Razorpay plan and billing term are configured/)
})
