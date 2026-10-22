import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { LoaderCircle } from 'lucide-react'
import { useSupabase } from '../../hooks/useSupabase.js'

function RequireAuth() {
  const { authLoading, user } = useSupabase()
  const location = useLocation()

  if (authLoading) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center text-sm text-[#647169]">
        <LoaderCircle className="mr-2 animate-spin" size={18} />
        Checking your session…
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return <Outlet />
}

export default RequireAuth
