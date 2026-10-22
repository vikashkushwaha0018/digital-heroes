import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

test('subscription table RLS permits member reads but reserves writes to admins', async () => {
  const schema = await read('supabase/migrations/20261021170000_initial_schema.sql')
  assert.match(
    schema,
    /create policy subscriptions_select_own_or_admin[\s\S]*?using \(user_id = \(select auth\.uid\(\)\) or \(select public\.is_admin\(\)\)\)/,
  )
  assert.match(
    schema,
    /create policy subscriptions_admin_manage[\s\S]*?using \(\(select public\.is_admin\(\)\)\)\s*with check \(\(select public\.is_admin\(\)\)\)/,
  )
  assert.doesNotMatch(
    schema,
    /create policy subscriptions_[\w]+\s+on public\.subscriptions for (insert|update|delete) to authenticated/i,
  )
  assert.match(schema, /alter table public\.subscriptions enable row level security/)
})

test('member eligibility RPC binds the caller to auth.uid and gates admin queries', async () => {
  const migration = await read('supabase/migrations/20261022130000_consistent_subscription_eligibility.sql')
  assert.match(migration, /requesting_user_id uuid := auth\.uid\(\)/)
  assert.match(
    migration,
    /if p_user_id is distinct from requesting_user_id and not public\.is_admin\(\) then/,
  )
  assert.match(
    migration,
    /revoke all on function public\.is_member_eligible_for_draw\(uuid, uuid\)\s+from public, anon, authenticated/,
  )
  assert.match(
    migration,
    /where \(requesting_admin and profile\.role = 'user'\)\s*or profile\.id = requesting_user_id/,
  )
  assert.match(
    migration,
    /if coalesce\(auth\.role\(\), ''\) <> 'service_role' and not public\.is_admin\(\) then/,
  )
})

test('database eligibility and admin counts share one subscription snapshot predicate', async () => {
  const migration = await read('supabase/migrations/20261022130000_consistent_subscription_eligibility.sql')
  assert.match(
    migration,
    /cross join lateral public\.subscription_snapshot_at\(profile\.id, now\(\)\) as snapshot\s*where profile\.role = 'user'\s*and snapshot\.qualifies/,
  )
  assert.match(
    migration,
    /left join lateral public\.subscription_snapshot_at\(\s*profile\.id,\s*target_draw\.closes_at\s*\) as snapshot/,
  )
  assert.match(
    migration,
    /chosen_subscription\.current_period_start <= p_as_of\s*and chosen_subscription\.current_period_end >= p_as_of/,
  )
  assert.match(
    migration,
    /create function public\.admin_subscription_snapshot\(p_user_ids uuid\[\]\)[\s\S]*?subscription_snapshot_at\(requested\.user_id, now\(\)\)/,
  )
})

test('admin dashboard summary uses the canonical subscriber count and keeps its contract', async () => {
  const original = await read('supabase/migrations/20261021230000_admin_publish_draw.sql')
  const replacement = await read('supabase/migrations/20261022150000_summary_subscription_count.sql')
  const service = await read('src/services/adminService.js')
  const originalSummary = original.match(
    /create function public\.admin_dashboard_summary\(\)([\s\S]*?)\$\$;/,
  )?.[1]
  const revisedSummary = replacement.match(
    /create or replace function public\.admin_dashboard_summary\(\)([\s\S]*?)\$\$;/,
  )?.[1]

  assert.ok(originalSummary)
  assert.ok(revisedSummary)
  assert.match(revisedSummary, /returns jsonb/)
  assert.match(revisedSummary, /if not public\.is_admin\(\) then/)
  assert.match(
    revisedSummary,
    /cross join lateral public\.subscription_snapshot_at\(profile\.id, now\(\)\) as snapshot\s*where profile\.role = 'user'\s*and snapshot\.qualifies/,
  )
  assert.doesNotMatch(revisedSummary, /from public\.subscriptions[\s\S]*?where status = 'active'/)

  const jsonKeys = (sql) => [...sql.matchAll(/'([a-z_]+)',\s*(?:\(|coalesce\()/g)]
    .map((match) => match[1])
  assert.deepEqual(jsonKeys(revisedSummary), jsonKeys(originalSummary))
  assert.match(service, /client\.rpc\('admin_dashboard_summary'\)/)
  assert.doesNotMatch(service, /client\.rpc\('admin_active_subscriber_count'\)/)
})

test('eligibility reporting is read-only and draw entries remain separate', async () => {
  const migration = await read('supabase/migrations/20261022130000_consistent_subscription_eligibility.sql')
  const eligibilityFunction = migration.split('create or replace function public.get_draw_eligibility')[1]
    .split('create function public.get_my_subscription_status')[0]
  assert.doesNotMatch(eligibilityFunction, /insert\s+into\s+public\.draw_entries/i)
  assert.match(
    await read('supabase/migrations/20261021230000_admin_publish_draw.sql'),
    /create unique index draw_entries_one_entry_per_user_draw\s+on public\.draw_entries \(draw_id, user_id\)/,
  )
  assert.match(migration, /if not public\.is_admin\(\) then/)
})

test('frontend does not contain service-role secrets and admin function retains verified auth', async () => {
  const service = await read('supabase/functions/admin-users/index.js')
  const config = await read('supabase/config.toml')
  const frontendService = await read('src/services/subscriptionService.js')
  assert.match(config, /verify_jwt = true/)
  assert.match(service, /authClient\.auth\.getUser\(token\)/)
  assert.match(service, /\.from\('profiles'\)[\s\S]*?\.eq\('id', authData\.user\.id\)/)
  assert.match(service, /adminClient\.rpc\('admin_subscription_snapshot'/)
  assert.match(service, /status: subscriptionsByUser\.get\(account\.id\)\.effective_status/)
  assert.doesNotMatch(frontendService, /SUPABASE_SERVICE_ROLE_KEY|service_role/i)
})
