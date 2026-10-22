import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''
const hasPlaceholderValues =
  supabaseUrl.includes('your-project-id') || supabaseAnonKey === 'your-supabase-anon-key'

function isValidSupabaseUrl(value) {
  try {
    const url = new URL(value)
    return (
      url.hostname.length > 0 &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' &&
          ['localhost', '127.0.0.1'].includes(url.hostname)))
    )
  } catch {
    return false
  }
}

export const supabaseSetupMessage =
  !supabaseUrl || !supabaseAnonKey || hasPlaceholderValues
    ? 'Add your VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY values to .env.local, then restart the dev server.'
    : !isValidSupabaseUrl(supabaseUrl)
      ? 'VITE_SUPABASE_URL must be a valid HTTPS URL (HTTP is supported for localhost only).'
      : ''

export const supabase = supabaseSetupMessage
  ? null
  : createClient(supabaseUrl, supabaseAnonKey)
