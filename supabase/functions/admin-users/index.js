import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

function response(status, body) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return response(500, { error: 'Admin user service is not configured.' })
  }

  const authorization = request.headers.get('Authorization') || ''
  const token = authorization.replace(/^Bearer\s+/i, '')
  if (!token) return response(401, { error: 'Authentication is required.' })

  try {
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: authData, error: authError } = await authClient.auth.getUser(token)
    if (authError || !authData.user) return response(401, { error: 'Invalid session.' })

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: profile, error: profileError } = await adminClient
      .from('profiles')
      .select('role')
      .eq('id', authData.user.id)
      .maybeSingle()
    if (profileError) throw profileError
    if (profile?.role !== 'admin') return response(403, { error: 'Administrator access required.' })

    const body = await request.json()
    const page = Math.max(1, Math.floor(Number(body.page) || 1))
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(body.pageSize) || 20)))
    const search = String(body.search || '').trim().toLocaleLowerCase()
    const roleFilter = ['user', 'admin'].includes(body.role) ? body.role : ''
    const statusFilter = String(body.subscriptionStatus || '')
    const allowedStatuses = ['none', 'pending', 'active', 'past_due', 'canceled', 'expired', 'invalid_period']
    const subscriptionFilter = allowedStatuses.includes(statusFilter) ? statusFilter : ''

    const authUsers = []
    const maxUsers = 10000
    for (let currentPage = 1; authUsers.length < maxUsers; currentPage += 1) {
      const { data, error } = await adminClient.auth.admin.listUsers({
        page: currentPage,
        perPage: 1000,
      })
      if (error) throw error
      authUsers.push(...data.users)
      if (data.users.length < 1000) break
    }
    if (authUsers.length >= maxUsers) {
      return response(413, {
        error: 'User directory exceeded this MVP endpoint limit; use a paginated database view.',
      })
    }

    const ids = authUsers.map((account) => account.id)
    const profileRows = []
    const subscriptionRows = []
    for (let start = 0; start < ids.length; start += 100) {
      const idBatch = ids.slice(start, start + 100)
      const [profilesResult, subscriptionsResult] = await Promise.all([
        adminClient
          .from('profiles')
          .select('id, display_name, avatar_url, role, created_at')
          .in('id', idBatch),
        adminClient.rpc('admin_subscription_snapshot', { p_user_ids: idBatch }),
      ])
      if (profilesResult.error) throw profilesResult.error
      if (subscriptionsResult.error) throw subscriptionsResult.error
      profileRows.push(...profilesResult.data)
      subscriptionRows.push(...subscriptionsResult.data)
    }

    const profilesById = new Map(profileRows.map((item) => [item.id, item]))
    const subscriptionsByUser = new Map(subscriptionRows.map((item) => [item.user_id, item]))

    const filteredUsers = authUsers
      .map((account) => {
        const accountProfile = profilesById.get(account.id)
        return {
          id: account.id,
          email: account.email || '',
          display_name: accountProfile?.display_name || account.user_metadata?.full_name || '',
          avatar_url: accountProfile?.avatar_url || '',
          role: accountProfile?.role || 'user',
          created_at: accountProfile?.created_at || account.created_at,
          subscription: subscriptionsByUser.has(account.id)
            ? {
                ...subscriptionsByUser.get(account.id),
                status: subscriptionsByUser.get(account.id).effective_status,
              }
            : null,
        }
      })
      .filter((account) => {
        const matchesRole = !roleFilter || account.role === roleFilter
        const matchesSearch =
          !search ||
          account.email.toLocaleLowerCase().includes(search) ||
          account.display_name.toLocaleLowerCase().includes(search)
        const subscriptionStatus = account.subscription?.status || 'none'
        const matchesSubscription =
          !subscriptionFilter || subscriptionStatus === subscriptionFilter
        return matchesRole && matchesSearch && matchesSubscription
      })
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))

    const start = (page - 1) * pageSize
    return response(200, {
      users: filteredUsers.slice(start, start + pageSize),
      total: filteredUsers.length,
      page,
      pageSize,
    })
  } catch (error) {
    console.error('admin-users failed:', error.message)
    return response(500, { error: 'Unable to load the administrator user directory.' })
  }
})