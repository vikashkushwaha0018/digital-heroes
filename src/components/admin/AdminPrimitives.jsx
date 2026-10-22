import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react'

export function PageHeading({ title, description, action }) {
  return (
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          {title}
        </h1>
        {description && <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function LoadingState({ label = 'Loading…' }) {
  return (
    <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-slate-500" role="status">
      <LoaderCircle className="animate-spin text-emerald-700" size={18} />
      {label}
    </div>
  )
}

export function Notice({ children, tone = 'error' }) {
  const styles =
    tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
      : tone === 'warning'
        ? 'border-amber-200 bg-amber-50 text-amber-950'
        : 'border-rose-200 bg-rose-50 text-rose-900'
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm leading-6 ${styles}`} role={tone === 'error' ? 'alert' : 'status'}>
      {tone === 'error' && <AlertCircle className="mt-1 shrink-0" size={16} />}
      <span>{children}</span>
    </div>
  )
}

export function EmptyState({ children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500">
      <Inbox className="mx-auto mb-3 text-slate-400" size={22} />
      {children}
    </div>
  )
}

export function StatusBadge({ children, tone }) {
  const label = String(children).toLowerCase()
  const styles =
    tone === 'gold' || ['pending', 'scheduled', 'draft', 'open'].some((word) => label.includes(word))
      ? 'bg-amber-50 text-amber-800 ring-amber-200'
      : ['approved', 'active', 'paid', 'published', 'eligible'].some((word) => label.includes(word))
        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
        : ['rejected', 'cancelled', 'expired', 'disqualified'].some((word) => label.includes(word))
          ? 'bg-rose-50 text-rose-800 ring-rose-200'
          : 'bg-slate-100 text-slate-700 ring-slate-200'
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ring-1 ring-inset ${styles}`}>
      {children}
    </span>
  )
}

export function StatCard({ label, value, hint, icon: Icon, accent = 'emerald' }) {
  const accents = {
    emerald: 'bg-emerald-50 text-emerald-800',
    gold: 'bg-amber-50 text-amber-800',
    blue: 'bg-sky-50 text-sky-800',
    slate: 'bg-slate-100 text-slate-700',
  }
  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_28px_-24px_rgba(15,23,42,0.35)] transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-3 break-words text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
        </div>
        {Icon && <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${accents[accent] || accents.emerald}`}><Icon size={19} /></span>}
      </div>
      {hint && <p className="mt-3 text-xs leading-5 text-slate-500">{hint}</p>}
    </article>
  )
}

export function TableContainer({ children }) {
  return <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">{children}</div>
}