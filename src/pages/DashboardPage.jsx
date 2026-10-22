import { useEffect, useState } from 'react'
import { ArrowRight, Building2, CreditCard, Flag, Heart, Sparkles, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useSupabase } from '../hooks/useSupabase.js'
import { listActiveCharities } from '../services/charityService.js'
import { getFeaturedCharities } from '../utils/charity.js'

const nextSteps = [
  {
    title: 'Review your subscription',
    description: 'See subscription records and check eligibility for configured draw periods.',
    to: '/subscription',
    action: 'View subscription',
    icon: CreditCard,
  },
  {
    title: 'Record a golf round',
    description: 'Your Stableford score history will be available here.',
    to: '/golf',
    action: 'Explore golf scores',
    icon: Flag,
  },
  {
    title: 'Choose a charity',
    description: 'Discover causes to support through your membership.',
    to: '/charities',
    action: 'Explore charities',
    icon: Heart,
  },
  {
    title: 'Follow the prize draw',
    description: 'See where monthly prizes and draw updates will appear.',
    to: '/prizes',
    action: 'Explore prize draws',
    icon: Trophy,
  },
]

function DashboardPage() {
  const { profile } = useSupabase()
  const [charities, setCharities] = useState([])
  const [charityError, setCharityError] = useState('')

  useEffect(() => {
    let active = true
    listActiveCharities()
      .then((items) => {
        if (active) setCharities(items)
      })
      .catch((error) => {
        if (active) setCharityError(error.message || 'Unable to load charity information.')
      })
    return () => {
      active = false
    }
  }, [])

  const selectedCharity = charities.find((charity) => charity.id === profile?.selected_charity_id)
  const featuredCharities = getFeaturedCharities(charities)

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-3xl bg-[#145b3c] px-6 py-8 text-white sm:px-9 sm:py-10">
        <div className="pointer-events-none absolute -right-12 -top-24 size-72 rounded-full border-[40px] border-white/5" />
        <div className="pointer-events-none absolute -bottom-36 right-36 size-72 rounded-full border-[40px] border-white/5" />
        <div className="relative max-w-2xl">
          <span className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold tracking-wide text-emerald-50">
            <Sparkles size={14} />
            YOUR PLAYER DASHBOARD
          </span>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Make every round count.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50/85 sm:text-base">
            Digital Heroes brings golf, giving, and good causes together. Review your membership,
            record a round, and follow configured draw periods.
          </p>
        </div>
      </section>

      <section aria-labelledby="charity-impact-heading" className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="rounded-2xl border border-[#e6ebe5] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[#eaf3ed] text-[#145b3c]">
              <Heart size={19} />
            </span>
            <div>
              <h2 className="font-semibold" id="charity-impact-heading">Your selected cause</h2>
              <p className="text-xs text-[#738078]">Your saved charity preference</p>
            </div>
          </div>
          {charityError ? (
            <p className="mt-4 text-sm text-red-700" role="alert">{charityError}</p>
          ) : selectedCharity ? (
            <div className="mt-4">
              <p className="font-medium">{selectedCharity.name}</p>
              <p className="mt-1 text-sm text-[#738078]">
                Contribution preference: {Number(profile.contribution_percentage).toLocaleString()}% of the applicable subscription fee.
              </p>
              <p className="mt-2 text-xs leading-5 text-[#859087]">
                This is your saved preference only. No contribution is recorded until a verified payment is processed.
              </p>
            </div>
          ) : (
            <div className="mt-4">
              <p className="text-sm text-[#738078]">Choose an active charity to set your preference.</p>
              <Link className="mt-3 inline-flex text-sm font-semibold text-[#145b3c]" to="/charities">Browse charities <ArrowRight className="ml-1" size={16} /></Link>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#e6ebe5] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-amber-50 text-amber-800">
              <Building2 size={19} />
            </span>
            <div>
              <h2 className="font-semibold">Featured charities</h2>
              <p className="text-xs text-[#738078]">Active spotlight partners</p>
            </div>
          </div>
          {featuredCharities.length ? (
            <ul className="mt-4 space-y-3">
              {featuredCharities.map((charity) => (
                <li className="flex items-center justify-between gap-3 text-sm" key={charity.id}>
                  <span className="font-medium">{charity.name}</span>
                  <Link className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#145b3c]" to={`/charities/${charity.slug}`}>
                    Learn more <ArrowRight size={14} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-[#738078]">No active featured charities are currently listed.</p>
          )}
        </div>
      </section>

      <section aria-labelledby="getting-started-heading">
        <div className="mb-4">
          <h2 id="getting-started-heading" className="text-lg font-semibold tracking-tight">
            Your starting point
          </h2>
          <p className="mt-1 text-sm text-[#738078]">
            Explore the main areas of your Digital Heroes account.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {nextSteps.map(({ title, description, to, action, icon: Icon }) => (
            <article
              key={to}
              className="flex min-h-52 flex-col rounded-2xl border border-[#e6ebe5] bg-white p-5"
            >
              <span className="mb-5 flex size-10 items-center justify-center rounded-xl bg-[#eaf3ed] text-[#145b3c]">
                <Icon size={20} />
              </span>
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-[#738078]">{description}</p>
              <Link
                to={to}
                className="mt-4 inline-flex w-fit items-center gap-2 text-sm font-semibold text-[#145b3c] hover:text-[#0e452d]"
              >
                {action}
                <ArrowRight size={16} />
              </Link>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-[#e6ebe5] bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#f3f5f2] text-[#647169]">
            <Sparkles size={19} />
          </span>
          <div>
            <h2 className="font-semibold">A solid foundation, ready to grow</h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-[#738078]">
              Subscription records are read from the protected database. Checkout and payment-provider
              processing are not connected, so this app will not activate a paid membership.
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}

export default DashboardPage
