import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { getPublishedResults } from '../src/utils/drawPresentation.js'
import { getDrawEntryWindowState } from '../src/utils/drawEntryWindow.js'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

test('unpublished draw results are never passed to the member results view', () => {
  const results = { numbers: [1, 2, 3, 4, 5] }
  assert.equal(getPublishedResults({ status: 'scheduled', results }), null)
  assert.equal(getPublishedResults({ status: 'closed', results }), null)
  assert.deepEqual(getPublishedResults({ status: 'published', results }), results)
})

test('member draw queries bind private entries and winnings to the authenticated identity', async () => {
  const service = await read('src/services/memberDrawService.js')
  assert.match(service, /client\.auth\.getUser\(\)/)
  assert.match(service, /\.from\('draw_entries'\)[\s\S]*?\.eq\('user_id', userId\)/)
  assert.match(service, /\.from\('winners'\)[\s\S]*?\.eq\('user_id', userId\)/)
  assert.match(service, /getMyDrawEligibility\(draw\.id\)/)
  assert.doesNotMatch(service, /\.from\('draw_entries'\)\s*\.insert/)
})

test('entry-window status reflects configured open times without creating entries or defining eligibility', () => {
  const draw = {
    status: 'open',
    opens_at: '2026-10-22T10:00:00.000Z',
    closes_at: '2026-10-22T12:00:00.000Z',
  }
  assert.equal(getDrawEntryWindowState(draw, Date.parse('2026-10-22T09:59:59.000Z')), 'not started')
  assert.equal(getDrawEntryWindowState(draw, Date.parse('2026-10-22T10:00:00.000Z')), 'opening')
  assert.equal(getDrawEntryWindowState(draw, Date.parse('2026-10-22T10:30:00.000Z')), 'open')
  assert.equal(getDrawEntryWindowState(draw, Date.parse('2026-10-22T12:00:00.000Z')), 'closing')
  assert.equal(getDrawEntryWindowState(draw, Date.parse('2026-10-22T12:00:01.000Z')), 'closed')
  assert.equal(getDrawEntryWindowState({ ...draw, closes_at: null }), 'not configured')
  assert.equal(getDrawEntryWindowState({ ...draw, status: 'scheduled' }), 'scheduled')
  assert.equal(getDrawEntryWindowState({ ...draw, status: 'published' }), 'closed')
  assert.equal(getDrawEntryWindowState({ ...draw, status: 'cancelled' }), 'cancelled')
})

test('RLS keeps entry writes admin-only and unpublished draws/results private to admins', async () => {
  const schema = await read('supabase/migrations/20261021170000_initial_schema.sql')
  const publicationGuard = await read('supabase/migrations/20261022200000_pause_draw_publication_pending_rules.sql')
  assert.match(schema, /create policy draw_entries_select_own_or_admin[\s\S]*?for select to authenticated[\s\S]*?user_id = \(select auth\.uid\(\)\) or \(select public\.is_admin\(\)\)/)
  assert.match(schema, /create policy draw_entries_admin_manage[\s\S]*?for all to authenticated[\s\S]*?using \(\(select public\.is_admin\(\)\)\)\s+with check \(\(select public\.is_admin\(\)\)\)/)
  assert.match(schema, /create policy draws_read_public_status_or_admin[\s\S]*?status in \('scheduled', 'open', 'published'\)[\s\S]*?or \(select public\.is_admin\(\)\)/)
  assert.match(schema, /create policy prize_pools_read_published_or_admin[\s\S]*?draws\.status = 'published'/)
  assert.match(publicationGuard, /revoke execute on function public\.admin_publish_draw\(uuid, integer\[\]\)[\s\S]*?from public, anon, authenticated, service_role/i)
})

test('draw eligibility safely reports members without a qualifying subscription as ineligible', async () => {
  const migration = await read('supabase/migrations/20261022130000_consistent_subscription_eligibility.sql')
  const eligibilityFunction = migration.split('create or replace function public.get_draw_eligibility')[1]
    .split('create function public.get_my_subscription_status')[0]
  assert.match(eligibilityFunction, /coalesce\(snapshot\.qualifies, false\) as member_eligible/)
  assert.match(eligibilityFunction, /when subscription_id is null then 'No subscription record is available\.'/)
  assert.match(eligibilityFunction, /return query[\s\S]*?explained_rows\.member_eligible/)
  assert.match(eligibilityFunction, /where \(requesting_admin and profile\.role = 'user'\)\s+or profile\.id = requesting_user_id/)
})

test('member page shows result data only through published result guard and reports unknown draw date', async () => {
  const page = await read('src/pages/MemberPrizeDrawsPage.jsx')
  assert.match(page, /getPublishedResults\(draw\)/)
  assert.match(page, /Draw date/)
  assert.match(page, /Not configured/)
  assert.match(page, /No entry is recorded/)
  assert.match(page, /proof_status/)
  assert.match(page, /payout_status/)
  assert.match(page, /pending product-owner approval/)
  assert.match(page, /Entry window status/)
  assert.match(page, /No scheduled, open, or published monthly draws are currently available/)
})

test('draw execution is disabled in UI, client service, and additive database guard', async () => {
  const migration = await read('supabase/migrations/20261022200000_pause_draw_publication_pending_rules.sql')
  const directPublicationGuard = await read('supabase/migrations/20261023010000_pause_direct_draw_publication.sql')
  const service = await read('src/services/adminService.js')
  const adminPage = await read('src/pages/admin/AdminDrawsPage.jsx')
  assert.match(
    migration,
    /revoke execute on function public\.admin_publish_draw\(uuid, integer\[\]\)\s+from public, anon, authenticated, service_role/i,
  )
  assert.match(service, /Draw simulation is paused until product owners approve/)
  assert.match(service, /Draw publication is paused until product owners approve/)
  assert.doesNotMatch(adminPage, /Run simulation|Confirm and publish/)
  assert.match(adminPage, /No simulation or publication is available/)
  assert.match(directPublicationGuard, /create trigger draws_block_unapproved_publication\s+before insert or update of status, results, published_at on public\.draws/)
  assert.match(directPublicationGuard, /if new\.status = 'published' then[\s\S]*?raise exception 'Draw publication is disabled until product rules are approved'/)
})

test('draw schema supports dates/windows/results/pools but has no explicit draw date', async () => {
  const schema = await read('supabase/migrations/20261021170000_initial_schema.sql')
  const draws = schema.split('create table public.draws')[1].split('create index draws_status_period_idx')[0]
  assert.match(draws, /period_start date/)
  assert.match(draws, /opens_at timestamptz/)
  assert.match(draws, /closes_at timestamptz/)
  assert.match(draws, /results jsonb/)
  assert.doesNotMatch(draws, /\bdraw_at\b|\bdraw_date\b/)
  assert.match(schema, /draws_read_public_status_or_admin[\s\S]*?status in \('scheduled', 'open', 'published'\)/)
  assert.match(schema, /draw_entries_select_own_or_admin[\s\S]*?user_id = \(select auth\.uid\(\)\)/)
  assert.match(schema, /winners_select_own_or_admin[\s\S]*?user_id = \(select auth\.uid\(\)\)/)
  assert.match(schema, /prize_pools_read_published_or_admin[\s\S]*?draws\.status = 'published'/)
})

test('admin draw configuration loads existing periods for editing without changing the draw method', async () => {
  const adminPage = await read('src/pages/admin/AdminDrawsPage.jsx')
  const service = await read('src/services/adminService.js')
  assert.match(adminPage, /function selectDraw\(draw\)/)
  assert.match(adminPage, /toLocalDateTimeInput\(draw\.opens_at\)/)
  assert.match(adminPage, /toLocalDateTimeInput\(draw\.closes_at\)/)
  assert.match(adminPage, /Start a new draw/)
  assert.doesNotMatch(adminPage, /<option value="algorithmic">/)
  assert.match(service, /status: existing\?\.status \|\| 'draft'/)
  assert.match(service, /Another monthly draw is already configured for the selected month/)
  assert.match(adminPage, /saveDraw\(\{ \.\.\.form, draw_id: selectedDraw\?\.id \}\)/)
  assert.doesNotMatch(service.split('export async function saveDraw')[1].split('export async function loadDrawPrizePools')[0], /draw_type: draw\.draw_type/)
})
