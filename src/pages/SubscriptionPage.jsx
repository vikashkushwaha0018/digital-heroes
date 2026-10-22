import { useEffect, useState } from 'react'
import { BadgeCheck, CalendarDays, CircleHelp, CreditCard, HeartHandshake } from 'lucide-react'
import { useSupabase } from '../hooks/useSupabase.js'
import {
  listConfiguredSubscriptionPlans,
  loadMySubscriptionDashboard,
  startMySubscriptionCheckout,
} from '../services/subscriptionService.js'

function formatDate(value) {
  if (!value) return 'Not provided'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Not provided'
    : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

function statusClass(status) {
  if (status === 'active' || status === 'eligible') {
    return 'bg-emerald-50 text-emerald-800 ring-emerald-200'
  }
  if (status === 'pending' || status === 'past_due') {
    return 'bg-amber-50 text-amber-900 ring-amber-200'
  }
  return 'bg-slate-100 text-slate-700 ring-slate-200'
}

function PlanCard({ plan, option, loading, error, charityReady, active, working, onSubscribe }) {
  const available = Boolean(option?.available && charityReady && !active)
  return (
    <article className="rounded-2xl border border-[#e6ebe5] bg-white p-5" key={plan}>
      <span className="flex size-10 items-center justify-center rounded-xl bg-[#eaf3ed] text-[#145b3c]">
        {plan === 'monthly' ? <CalendarDays size={19} /> : <BadgeCheck size={19} />}
      </span>
      <h3 className="mt-4 text-base font-semibold capitalize">{plan} subscription</h3>
      <p className="mt-2 text-sm leading-6 text-[#738078]">
        {plan === 'monthly'
          ? 'A month-to-month subscription period.'
          : 'A yearly subscription period. The configured rate must be discounted against twelve monthly payments.'}
      </p>
      {loading ? (
        <p className="mt-3 text-sm text-slate-500">Loading approved provider price…</p>
      ) : option?.amount != null ? (
        <p className="mt-3 text-2xl font-semibold">
          {new Intl.NumberFormat(undefined, { style: 'currency', currency: option.currency }).format(option.amount)}
          <span className="ml-1 text-xs font-normal text-slate-500">/{plan === 'yearly' ? 'year' : 'month'}</span>
        </p>
      ) : (
        <p className="mt-3 text-sm font-medium text-amber-900">
          {option?.reason || error || 'Price is not configured by the payment provider.'}
        </p>
      )}
      {!loading && option && !option.available && option.amount != null && (
        <p className="mt-2 text-xs text-amber-900">{option.reason || 'Checkout is not configured for this plan.'}</p>
      )}
      {plan === 'yearly' && option?.available && (
        <p className="mt-2 text-xs text-emerald-800">Discounted yearly price verified against the configured monthly plan.</p>
      )}
      {!charityReady && (
        <p className="mt-3 text-xs text-amber-900">Choose an active charity and save a contribution preference of at least 10% before subscribing.</p>
      )}
      {active && (
        <p className="mt-3 text-xs text-emerald-900">You already have a qualifying active subscription.</p>
      )}
      <button
        className="mt-4 w-full rounded-lg bg-[#145b3c] px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        disabled={!available || working}
        onClick={() => onSubscribe(plan)}
        type="button"
      >
        {working ? 'Opening secure checkout…' : available ? `Subscribe ${plan === 'yearly' ? 'yearly' : 'monthly'}` : 'Unavailable'}
      </button>
      <p className="mt-3 text-xs text-slate-500">
        Membership activates only after a payment-confirming Razorpay webhook is verified. Card details are handled by Razorpay Checkout.
      </p>
    </article>
  )
}

function SubscriptionPage() {
  const { profile, user } = useSupabase()
  const [dashboard, setDashboard] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [plans, setPlans] = useState([])
  const [plansLoading, setPlansLoading] = useState(true)
  const [plansError, setPlansError] = useState('')
  const [checkoutPlan, setCheckoutPlan] = useState('')
  const [checkoutError, setCheckoutError] = useState('')
  const [paymentNotice, setPaymentNotice] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    let active = true
    loadMySubscriptionDashboard()
      .then((result) => {
        if (active) setDashboard(result)
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'Unable to load subscription details.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    listConfiguredSubscriptionPlans()
      .then((result) => {
        if (active) setPlans(result)
      })
      .catch((loadError) => {
        if (active) setPlansError(loadError.message || 'Approved subscription prices are unavailable.')
      })
      .finally(() => {
        if (active) setPlansLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function handleSubscribe(plan) {
    setCheckoutPlan(plan)
    setCheckoutError('')
    setPaymentNotice('')
    try {
      const result = await startMySubscriptionCheckout(plan, user?.email)
      if (result.dismissed) {
        setPaymentNotice('Checkout was closed. Your subscription status has not been changed.')
      } else if (result.failed) {
        setCheckoutError('Payment was not completed or confirmed. Your subscription remains unchanged.')
      } else if (result.verified) {
        setPaymentNotice('Checkout signature verified. Membership remains pending until Razorpay confirms the charge through its verified webhook.')
        try {
          const refreshed = await loadMySubscriptionDashboard()
          setDashboard(refreshed)
          if (refreshed.currentSubscription.effective_status === 'active') {
            setPaymentNotice('Razorpay confirmed the payment and the database shows an active subscription.')
          }
        } catch (refreshError) {
          setError(`Checkout signature verified, but status could not be refreshed: ${refreshError.message || 'Please retry.'}`)
        }
      }
    } catch (checkoutFailure) {
      setCheckoutError(checkoutFailure.message || 'Unable to start or verify checkout.')
    } finally {
      setCheckoutPlan('')
    }
  }

  async function handleRefreshStatus() {
    setRefreshing(true)
    setError('')
    try {
      setDashboard(await loadMySubscriptionDashboard())
    } catch (refreshError) {
      setError(refreshError.message || 'Unable to refresh subscription information.')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="space-y-7">
      <header>
        <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#145b3c]">
          <CreditCard size={15} /> Membership
        </span>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Subscription</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#738078]">
          Review subscription records and see how they relate to configured monthly draw periods.
        </p>
      </header>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900" role="alert">
          {error}
        </p>
      )}
      {checkoutError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900" role="alert">
          {checkoutError}
        </p>
      )}
      {paymentNotice && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
          {paymentNotice}
        </p>
      )}
      {!plansLoading && !plans.some((plan) => plan.available) && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950" role="status">
          Payment setup is pending. Subscription checkout is unavailable until approved Razorpay plans and secure server configuration are ready. No payment has been taken.
        </p>
      )}
      {loading ? (
        <div className="rounded-2xl border border-[#e6ebe5] bg-white px-5 py-12 text-center text-sm text-[#738078]" role="status">
          Loading subscription information…
        </div>
      ) : dashboard ? (
        <>
          <section aria-labelledby="plans-heading">
            <div className="mb-4">
              <h2 className="text-lg font-semibold" id="plans-heading">Available plans</h2>
              <p className="mt-1 text-sm text-[#738078]">Choose from the subscription periods represented by the platform.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {['monthly', 'yearly'].map((plan) => (
                <PlanCard
                  active={Boolean(dashboard.currentSubscription.qualifies)}
                  error={plansError}
                  key={plan}
                  loading={plansLoading}
                  onSubscribe={handleSubscribe}
                  option={plans.find((item) => item.plan === plan)}
                  plan={plan}
                  charityReady={Boolean(
                    profile?.selected_charity_id && Number(profile.contribution_percentage) >= 10,
                  )}
                  working={checkoutPlan !== ''}
                />
              ))}
            </div>
          </section>

          <section aria-labelledby="subscription-records-heading" className="rounded-2xl border border-[#e6ebe5] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold" id="subscription-records-heading">Current subscription status</h2>
              <button
                className="rounded-lg border border-[#d7e0d8] px-3 py-2 text-sm font-medium text-[#145b3c] disabled:opacity-50"
                disabled={refreshing}
                onClick={handleRefreshStatus}
                type="button"
              >
                {refreshing ? 'Refreshing…' : 'Refresh status'}
              </button>
            </div>
            <p className="mt-1 text-sm text-[#738078]">The database selects the most recently started subscription period at the current time.</p>
            <article className="mt-4 rounded-xl border border-[#edf0ec] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">
                    {dashboard.currentSubscription.plan
                      ? `${dashboard.currentSubscription.plan} plan`
                      : 'No current subscription'}
                  </h3>
                  {dashboard.currentSubscription.current_period_end && (
                    <p className="mt-1 text-sm text-[#738078]">
                      Period ends {formatDate(dashboard.currentSubscription.current_period_end)}
                    </p>
                  )}
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${statusClass(dashboard.currentSubscription.effective_status)}`}>
                  {dashboard.currentSubscription.effective_status.replaceAll('_', ' ')}
                </span>
              </div>
            </article>
            <h3 className="mt-6 text-sm font-semibold">Subscription history</h3>
            <p className="mt-1 text-xs text-[#738078]">Historical records show their stored status and billing dates.</p>
            {dashboard.subscriptions.length ? (
              <div className="mt-5 space-y-3">
                {dashboard.subscriptions.map((subscription) => {
                  return (
                    <article className="rounded-xl border border-[#edf0ec] p-4" key={subscription.id}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-semibold capitalize">{subscription.plan} plan</h3>
                          <p className="mt-1 text-sm text-[#738078]">
                            {new Intl.NumberFormat(undefined, {
                              style: 'currency',
                              currency: subscription.currency,
                            }).format(Number(subscription.amount))}
                          </p>
                        </div>
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${statusClass(subscription.status)}`}>
                          {subscription.status.replaceAll('_', ' ')}
                        </span>
                      </div>
                      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                        <div><dt className="text-xs text-[#738078]">Period starts</dt><dd className="mt-1">{formatDate(subscription.current_period_start)}</dd></div>
                        <div><dt className="text-xs text-[#738078]">Period ends</dt><dd className="mt-1">{formatDate(subscription.current_period_end)}</dd></div>
                      </dl>
                      {subscription.cancel_at_period_end && (
                        <p className="mt-3 text-xs text-amber-900">Cancellation is marked as scheduled at period end in this record.</p>
                      )}
                    </article>
                  )
                })}
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No subscription record is available for your account.</p>
            )}
          </section>

          <section aria-labelledby="eligibility-heading">
            <div className="mb-4">
              <h2 className="text-lg font-semibold" id="eligibility-heading">Monthly draw eligibility</h2>
              <p className="mt-1 text-sm text-[#738078]">
                The database checks whether an active subscription period covers the configured draw closing time.
              </p>
            </div>
            {dashboard.eligibility.length ? (
              <div className="space-y-3">
                {dashboard.eligibility.map(({ draw, result }) => (
                  <article className="rounded-2xl border border-[#e6ebe5] bg-white p-5" key={draw.id}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="font-semibold">
                        {new Date(`${draw.period_start}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                      </h3>
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${statusClass(result.eligible ? 'eligible' : 'not eligible')}`}>
                        {result.eligible ? 'Eligible by subscription' : 'Not eligible'}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-[#526158]">{result.reason}</p>
                    <p className="mt-2 text-xs text-[#738078]">Entry window closes: {formatDate(draw.closes_at)}</p>
                  </article>
                ))}
              </div>
            ) : (
              <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                <CircleHelp className="mt-0.5 shrink-0" size={18} />
                <p>No scheduled or open monthly draw is currently available to check.</p>
              </div>
            )}
            <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-[#738078]">
              <HeartHandshake className="mt-0.5 shrink-0" size={15} />
              Eligibility is not a draw entry. Entries remain unavailable until entry rules are approved and member entry submission is implemented.
            </p>
          </section>
        </>
      ) : (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
          <p>{error || 'Subscription information is unavailable.'}</p>
          <button
            className="mt-3 rounded-lg border border-rose-300 px-3 py-2 font-medium disabled:opacity-50"
            disabled={refreshing}
            onClick={handleRefreshStatus}
            type="button"
          >
            {refreshing ? 'Retrying…' : 'Try again'}
          </button>
        </div>
      )}
    </div>
  )
}

export default SubscriptionPage
