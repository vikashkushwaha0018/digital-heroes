import { supabase } from './supabaseClient.js'

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set the VITE_SUPABASE_URL and public key.')
  }
  return supabase
}

function throwIfError(error) {
  if (error) throw new Error(error.message || 'Unable to load subscription information.')
}

async function throwIfFunctionError(error) {
  if (!error) return
  let message = error.message || 'The subscription service could not complete the request.'
  if (error.context instanceof Response) {
    const payload = await error.context.clone().json().catch(() => null)
    if (typeof payload?.error === 'string') message = payload.error
  }
  throw new Error(message)
}

export async function listMySubscriptions() {
  const client = requireClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  throwIfError(authError)
  if (!authData.user) throw new Error('Sign in to view your subscription information.')

  const { data, error } = await client
    .from('subscriptions')
    .select(
      'id, plan, status, amount, currency, current_period_start, current_period_end, cancel_at_period_end, canceled_at, created_at',
    )
    .eq('user_id', authData.user.id)
    .order('created_at', { ascending: false })
    .limit(20)
  throwIfError(error)
  return data
}

export async function getMySubscriptionStatus() {
  const client = requireClient()
  const { data, error } = await client.rpc('get_my_subscription_status')
  throwIfError(error)
  if (!Array.isArray(data) || data.length !== 1) {
    throw new Error('Current subscription status was not returned.')
  }
  return data[0]
}

export async function listConfiguredSubscriptionPlans() {
  const client = requireClient()
  const { data, error } = await client.functions.invoke('razorpay-billing', {
    body: { action: 'plans' },
  })
  await throwIfFunctionError(error)
  if (!Array.isArray(data?.plans)) {
    throw new Error('The subscription plan service returned an invalid response.')
  }
  return data.plans
}

function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-razorpay-checkout]')
    if (existing) {
      existing.addEventListener('load', resolve, { once: true })
      existing.addEventListener('error', () => reject(new Error('Razorpay checkout could not be loaded.')), {
        once: true,
      })
      return
    }
    const script = document.createElement('script')
    script.dataset.razorpayCheckout = 'true'
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.async = true
    script.onload = resolve
    script.onerror = () => reject(new Error('Razorpay checkout could not be loaded.'))
    document.head.appendChild(script)
  })
}

export async function startMySubscriptionCheckout(plan, email) {
  if (!['monthly', 'yearly'].includes(plan)) {
    throw new Error('Select an available monthly or yearly plan.')
  }
  const client = requireClient()
  const { data, error } = await client.functions.invoke('razorpay-billing', {
    body: { action: 'create_subscription', plan },
  })
  await throwIfFunctionError(error)
  if (!data?.subscription_id || !data?.key_id) {
    throw new Error(data?.error || 'Razorpay did not return a checkout reference.')
  }
  await loadRazorpayCheckout()

  return new Promise((resolve, reject) => {
    let settled = false
    const checkout = new window.Razorpay({
      key: data.key_id,
      subscription_id: data.subscription_id,
      name: 'Digital Heroes',
      description: `${plan === 'yearly' ? 'Yearly' : 'Monthly'} membership`,
      prefill: { email: email || '' },
      theme: { color: '#145b3c' },
      handler: async (checkoutResponse) => {
        try {
          const { data: verification, error: verificationError } = await client.functions.invoke(
            'razorpay-billing',
            {
              body: {
                action: 'verify_checkout',
                razorpay_payment_id: checkoutResponse.razorpay_payment_id,
                razorpay_subscription_id: checkoutResponse.razorpay_subscription_id,
                razorpay_signature: checkoutResponse.razorpay_signature,
              },
            },
          )
          await throwIfFunctionError(verificationError)
          if (!verification?.verified) {
            throw new Error(verification?.error || 'Payment verification was not confirmed.')
          }
          settled = true
          resolve(verification)
        } catch (verificationError) {
          settled = true
          reject(verificationError)
        }
      },
      modal: {
        ondismiss: () => {
          if (!settled) {
            settled = true
            resolve({ dismissed: true })
          }
        },
      },
    })
    checkout.on('payment.failed', () => {
      if (!settled) {
        settled = true
        resolve({ failed: true })
      }
    })
    checkout.open()
  })
}

export async function listDrawsForEligibility() {
  const client = requireClient()
  const { data, error } = await client
    .from('draws')
    .select('id, period_start, period_end, status, closes_at')
    .in('status', ['scheduled', 'open'])
    .order('period_start', { ascending: true })
    .limit(12)
  throwIfError(error)
  return data
}

export async function getMyDrawEligibility(drawId) {
  const client = requireClient()
  const { data, error } = await client.rpc('get_draw_eligibility', {
    p_draw_id: drawId,
    p_page: 1,
    p_page_size: 1,
  })
  throwIfError(error)
  if (!Array.isArray(data) || data.length !== 1) {
    throw new Error('Eligibility information was not returned for your account.')
  }
  return data[0]
}

export async function loadMySubscriptionDashboard() {
  const [subscriptions, currentSubscription, draws] = await Promise.all([
    listMySubscriptions(),
    getMySubscriptionStatus(),
    listDrawsForEligibility(),
  ])
  const eligibility = await Promise.all(
    draws.map(async (draw) => ({
      draw,
      result: await getMyDrawEligibility(draw.id),
    })),
  )
  return { subscriptions, currentSubscription, eligibility }
}
