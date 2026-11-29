
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useSupabase } from '../hooks/useSupabase.js'

export default function ResetPasswordPage() {
  const { client, isConfigured } = useSupabase()
  const navigate = useNavigate()

  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setMessage('')

    if (password.length < 6) {
      setError('Password must contain at least 6 characters.')
      return
    }

    if (password !== confirmation) {
      setError('Passwords do not match.')
      return
    }

    if (!isConfigured || !client) {
      setError('Supabase is not configured.')
      return
    }

    setSubmitting(true)

    try {
      const { error } = await client.auth.updateUser({ password })

      if (error) throw error

      setMessage('Password updated successfully. Redirecting to login...')
      setTimeout(() => navigate('/login', { replace: true }), 1500)
    } catch (err) {
      setError(err.message || 'Unable to update password.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-4 rounded-xl border p-6"
      >
        <h1 className="text-2xl font-bold">Reset password</h1>
        <p>Enter your new password below.</p>

        <input
          type="password"
          placeholder="New password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          minLength={6}
          autoComplete="new-password"
          className="w-full rounded border p-3"
        />

        <input
          type="password"
          placeholder="Confirm new password"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          required
          minLength={6}
          autoComplete="new-password"
          className="w-full rounded border p-3"
        />

        {error && <p className="text-red-600">{error}</p>}
        {message && <p className="text-green-600">{message}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded bg-blue-600 p-3 text-white disabled:opacity-50"
        >
          {submitting ? 'Updating...' : 'Update password'}
        </button>

        <Link to="/login" className="block text-center underline">
          Back to login
        </Link>
      </form>
    </main>
  )
}
