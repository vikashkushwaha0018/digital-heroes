import { CheckCircle2, CircleHelp, Database, ShieldCheck } from 'lucide-react'
import { PageHeading, StatusBadge } from '../../components/admin/AdminPrimitives.jsx'
import { useSupabase } from '../../hooks/useSupabase.js'

function AdminSettingsPage() {
  const { isConfigured, profile, user } = useSupabase()
  const checks = [
    { label: 'Supabase client configured', okay: isConfigured },
    { label: 'Authenticated administrator', okay: profile?.role === 'admin' },
    { label: 'Database admin profile loaded', okay: Boolean(profile?.id) },
  ]

  return (
    <div>
      <PageHeading title="Settings & system status" description="Review administrator identity and the setup requirements for secure production operations." />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800"><ShieldCheck size={20} /></span><h2 className="font-semibold">Access and connection</h2></div>
          <dl className="mt-6 space-y-4 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Signed-in account</dt><dd className="break-all text-right font-medium">{user?.email}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Database role</dt><dd><StatusBadge tone="gold">{profile?.role || 'Unknown'}</StatusBadge></dd></div>
            {checks.map((check) => <div className="flex items-center justify-between gap-3" key={check.label}><dt className="text-slate-600">{check.label}</dt><dd className={check.okay ? 'text-emerald-700' : 'text-amber-700'}>{check.okay ? <CheckCircle2 size={19} /> : <CircleHelp size={19} />}</dd></div>)}
          </dl>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-xl bg-sky-50 text-sky-800"><Database size={20} /></span><h2 className="font-semibold">Database prerequisites</h2></div>
          <ul className="mt-5 space-y-3 text-sm leading-6 text-slate-600">
            <li>Apply the initial schema migration and the admin draw publishing migration using Supabase CLI.</li>
            <li>Provision the first admin role from the trusted Supabase SQL editor; do not grant admin from signup metadata.</li>
            <li>Deploy the <code className="rounded bg-slate-100 px-1 py-0.5">admin-users</code> Edge Function and keep its service-role secret in Supabase Function secrets only.</li>
            <li>Enable email authentication and configure allowed login redirects for local development and the production domain.</li>
            <li>Review the unresolved draw eligibility and prize-pool funding assumptions before running a live draw.</li>
          </ul>
        </section>
      </div>
    </div>
  )
}

export default AdminSettingsPage
