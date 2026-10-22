import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { isDiscountedYearlyPlan, verifyCheckoutSignature } from '../_shared/razorpay.js'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

function response(status, body) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

function parsePositiveInteger(value, maximum) {
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 && number <= maximum ? number : null
}

function providerConfig() {
  return {
    url: Deno.env.get('SUPABASE_URL'),
    anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
    serviceRoleKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    keyId: Deno.env.get('RAZORPAY_KEY_ID'),
    keySecret: Deno.env.get('RAZORPAY_KEY_SECRET'),
  }
}

function planConfig(plan) {
  if (plan === 'monthly') {
    return {
      plan,
      providerPlanId: Deno.env.get('RAZORPAY_MONTHLY_PLAN_ID'),
      totalCount: parsePositiveInteger(Deno.env.get('RAZORPAY_MONTHLY_TOTAL_COUNT'), 1200),
      expectedPeriod: 'monthly',
    }
  }
  if (plan === 'yearly') {
    return {
      plan,
      providerPlanId: Deno.env.get('RAZORPAY_YEARLY_PLAN_ID'),
      totalCount: parsePositiveInteger(Deno.env.get('RAZORPAY_YEARLY_TOTAL_COUNT'), 100),
      expectedPeriod: 'yearly',
    }
  }
  return null
}

function basicAuth(keyId, keySecret) {
  return `Basic ${btoa(`${keyId}:${keySecret}`)}`
}

async function razorpayRequest(path, { method = 'GET', body } = {}, config) {
  const result = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: basicAuth(config.keyId, config.keySecret),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const payload = await result.json().catch(() => null)
  if (!result.ok) {
    console.error('Razorpay API request failed:', result.status, payload?.error?.code || 'provider_error')
    throw new Error('Payment provider could not complete the request.')
  }
  return payload
}

async function getPlan(plan, config) {
  const selected = planConfig(plan)
  if (!selected?.providerPlanId || !config.keyId || !config.keySecret) return null
  const providerPlan = await razorpayRequest(
    `/plans/${encodeURIComponent(selected.providerPlanId)}`,
    {},
    config,
  )
  const amount = Number(providerPlan?.item?.amount)
  const currency = providerPlan?.item?.currency
  const period = providerPlan?.period
  const interval = Number(providerPlan?.interval)
  if (
    providerPlan?.id !== selected.providerPlanId ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    currency !== 'INR' ||
    period !== selected.expectedPeriod ||
    interval !== 1
  ) {
    throw new Error('Configured Razorpay plan does not match the approved billing period or currency.')
  }
  return {
    plan,
    amountMinor: amount,
    amount: amount / 100,
    currency,
    providerPlanId: selected.providerPlanId,
    totalCount: selected.totalCount,
    available: Boolean(selected.totalCount),
    reason: selected.totalCount
      ? null
      : 'The configured billing-cycle count is unavailable pending product approval.',
  }
}

function getClients(config, token) {
  const authClient = createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const adminClient = createClient(config.url, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return { authClient, adminClient, token }
}

async function authenticate(request, config) {
  if (!config.url || !config.anonKey || !config.serviceRoleKey) {
    throw new Error('Billing service is not configured.')
  }
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { authClient, adminClient } = getClients(config, token)
  const { data, error } = await authClient.auth.getUser(token)
  if (error || !data.user) return null
  return { user: data.user, adminClient }
}

async function listPlans(config) {
  if (!config.keyId || !config.keySecret) {
    return response(200, {
      plans: ['monthly', 'yearly'].map((plan) => ({
        plan,
        available: false,
        reason: 'Razorpay API credentials are not configured on the server.',
      })),
    })
  }
  try {
    const plans = await Promise.all([
      getPlan('monthly', config),
      getPlan('yearly', config),
    ])
    const [monthly, yearly] = plans
    if (yearly && !isDiscountedYearlyPlan(yearly, monthly)) {
      yearly.available = false
      yearly.reason = 'A matching monthly price is required and the yearly Razorpay plan must cost less than twelve monthly payments.'
    }
    return response(200, {
      plans: plans.map((item, index) => item || ({
        plan: index === 0 ? 'monthly' : 'yearly',
        available: false,
        reason: 'The corresponding Razorpay plan ID is not configured on the server.',
      })),
    })
  } catch (error) {
    console.error('Unable to read Razorpay plans:', error.message)
    return response(503, { error: 'Approved subscription prices are currently unavailable.' })
  }
}

async function createSubscription(plan, user, adminClient, config) {
  const selected = planConfig(plan)
  if (!selected?.providerPlanId || !selected.totalCount || !config.keyId || !config.keySecret) {
    return response(503, {
      error: 'This subscription option is unavailable until its approved Razorpay plan and billing term are configured.',
    })
  }

  const { data: profile, error: profileError } = await adminClient
    .from('profiles')
    .select('selected_charity_id, contribution_percentage')
    .eq('id', user.id)
    .maybeSingle()
  if (profileError) throw profileError
  if (!profile?.selected_charity_id || Number(profile.contribution_percentage) < 10) {
    return response(409, { error: 'Select an active charity and a contribution of at least 10% before subscribing.' })
  }
  const { data: charity, error: charityError } = await adminClient
    .from('charities')
    .select('id')
    .eq('id', profile.selected_charity_id)
    .eq('is_active', true)
    .maybeSingle()
  if (charityError) throw charityError
  if (!charity) {
    return response(409, { error: 'Your selected charity is no longer active. Choose an active charity before subscribing.' })
  }

  const { data: current, error: currentError } = await adminClient.rpc(
    'admin_subscription_snapshot',
    { p_user_ids: [user.id] },
  )
  if (currentError) throw currentError
  if (current?.[0]?.qualifies) {
    return response(409, { error: 'You already have an active subscription.' })
  }

  const { data: pending, error: pendingError } = await adminClient
    .from('subscriptions')
    .select('id, plan, provider_subscription_id')
    .eq('user_id', user.id)
    .eq('plan', plan)
    .eq('provider', 'razorpay')
    .eq('status', 'pending')
    .not('provider_subscription_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (pendingError) throw pendingError
  if (pending?.provider_subscription_id) {
    return response(200, {
      subscription_id: pending.provider_subscription_id,
      key_id: config.keyId,
      plan,
      reused_pending_subscription: true,
    })
  }

  const planDetails = await getPlan(plan, config)
  if (!planDetails?.available) {
    return response(503, { error: planDetails?.reason || 'The configured subscription plan is not ready for checkout.' })
  }
  if (plan === 'yearly') {
    const monthlyDetails = await getPlan('monthly', config)
    if (!isDiscountedYearlyPlan(planDetails, monthlyDetails)) {
      return response(503, { error: 'The configured yearly plan must be discounted against twelve monthly payments.' })
    }
  }

  const providerSubscription = await razorpayRequest('/subscriptions', {
    method: 'POST',
    body: {
      plan_id: planDetails.providerPlanId,
      total_count: planDetails.totalCount,
      customer_notify: true,
      notes: {
        digital_heroes_user_id: user.id,
        digital_heroes_charity_id: profile.selected_charity_id,
      },
    },
  }, config)
  if (!providerSubscription?.id) {
    throw new Error('Razorpay did not return a subscription reference.')
  }

  const { error: insertError } = await adminClient.from('subscriptions').insert({
    user_id: user.id,
    plan,
    status: 'pending',
    amount: planDetails.amount,
    currency: planDetails.currency,
    provider: 'razorpay',
    provider_subscription_id: providerSubscription.id,
    provider_plan_id: planDetails.providerPlanId,
  })
  if (insertError) {
    try {
      await razorpayRequest(`/subscriptions/${encodeURIComponent(providerSubscription.id)}/cancel`, {
        method: 'POST',
        body: { cancel_at_cycle_end: false },
      }, config)
    } catch (cancelError) {
      console.error('Could not cancel unrecorded Razorpay subscription:', cancelError.message)
    }
    throw insertError
  }

  return response(200, {
    subscription_id: providerSubscription.id,
    key_id: config.keyId,
    plan,
  })
}

async function verifyCheckout(body, user, adminClient, config) {
  const { razorpay_payment_id: paymentId, razorpay_subscription_id: subscriptionId, razorpay_signature: signature } = body
  if (
    typeof paymentId !== 'string' ||
    typeof subscriptionId !== 'string' ||
    typeof signature !== 'string' ||
    !config.keySecret
  ) {
    return response(400, { error: 'Checkout verification data is incomplete.' })
  }
  const { data: subscription, error } = await adminClient
    .from('subscriptions')
    .select('id, status')
    .eq('provider', 'razorpay')
    .eq('provider_subscription_id', subscriptionId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (error) throw error
  if (!subscription) return response(403, { error: 'This payment does not belong to your account.' })

  const valid = await verifyCheckoutSignature({
    paymentId,
    subscriptionId,
    signature,
    secret: config.keySecret,
  })
  if (!valid) return response(400, { error: 'Payment signature verification failed.' })

  return response(200, {
    verified: true,
    status: subscription.status,
    message: 'Checkout signature verified. Membership activates only after Razorpay confirms the payment by webhook.',
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' })
  if (Number(request.headers.get('Content-Length') || 0) > 100_000) {
    return response(413, { error: 'Billing request is too large.' })
  }

  const config = providerConfig()
  try {
    const session = await authenticate(request, config)
    if (!session) return response(401, { error: 'A valid member session is required.' })

    let body
    try {
      body = await request.json()
    } catch {
      return response(400, { error: 'Billing request must be valid JSON.' })
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return response(400, { error: 'Billing request must be a JSON object.' })
    }
    if (body.action === 'plans') return await listPlans(config)
    if (body.action === 'create_subscription') {
      return await createSubscription(body.plan, session.user, session.adminClient, config)
    }
    if (body.action === 'verify_checkout') {
      return await verifyCheckout(body, session.user, session.adminClient, config)
    }
    return response(400, { error: 'Unsupported billing action.' })
  } catch (error) {
    console.error('razorpay-billing failed:', error.message)
    return response(500, { error: 'Unable to complete the subscription request.' })
  }
})
