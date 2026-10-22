import { Link } from 'react-router-dom'

function NotFoundPage() {
  return (
    <section className="mx-auto max-w-xl rounded-2xl border border-[#e6ebe5] bg-white px-6 py-10 text-center">
      <p className="text-sm font-semibold text-[#145b3c]">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-3 text-sm text-[#738078]">That page doesn’t exist or may have moved.</p>
      <Link
        to="/"
        className="mt-6 inline-flex rounded-lg bg-[#145b3c] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0e452d]"
      >
        Return to dashboard
      </Link>
    </section>
  )
}

export default NotFoundPage
