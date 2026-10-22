import { ArrowLeft, Construction } from 'lucide-react'
import { Link } from 'react-router-dom'

function FeaturePage({ title, description }) {
  return (
    <section className="mx-auto max-w-2xl rounded-2xl border border-[#e6ebe5] bg-white px-6 py-10 text-center sm:px-10">
      <span className="mx-auto mb-5 flex size-12 items-center justify-center rounded-2xl bg-[#eaf3ed] text-[#145b3c]">
        <Construction size={22} />
      </span>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-[#738078]">{description}</p>
      <p className="mt-4 text-xs font-medium uppercase tracking-wider text-[#87928a]">
        Feature setup not included in this first step
      </p>
      <Link
        to="/"
        className="mt-7 inline-flex items-center gap-2 rounded-lg bg-[#145b3c] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0e452d]"
      >
        <ArrowLeft size={16} />
        Back to dashboard
      </Link>
    </section>
  )
}

export default FeaturePage
