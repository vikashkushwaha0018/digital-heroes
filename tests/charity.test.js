import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  filterCharities,
  getFeaturedCharities,
  validateContributionPercentage,
} from '../src/utils/charity.js'
import { getSafeExternalUrl } from '../src/utils/externalUrl.js'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

const charities = [
  { id: '1', name: 'Wildlife Fund', description: 'Protect native species', is_active: true, is_featured: true },
  { id: '2', name: 'Community Aid', description: 'Support local families', is_active: true, is_featured: false },
  { id: '3', name: 'Arts Trust', description: 'Local art programmes', is_active: false, is_featured: true },
]

test('directory search and featured filter operate over active directory records', () => {
  assert.deepEqual(filterCharities(charities, { search: 'NATIVE' }).map((item) => item.id), ['1'])
  assert.deepEqual(filterCharities(charities, { featuredOnly: true }).map((item) => item.id), ['1'])
})

test('featured spotlight excludes inactive charities and selects deterministically', () => {
  assert.deepEqual(getFeaturedCharities(charities).map((item) => item.id), ['1'])
  assert.deepEqual(getFeaturedCharities([
    { ...charities[0], name: 'Zulu' },
    { ...charities[1], is_featured: true, name: 'Alpha' },
  ]).map((item) => item.name), ['Alpha', 'Zulu'])
})

test('contribution preferences honor the existing 10–100 percent database constraint', () => {
  assert.equal(validateContributionPercentage('10'), 10)
  assert.equal(validateContributionPercentage(65.5), 65.5)
  for (const invalid of [9.99, 100.01, NaN, 'not a number']) {
    assert.throws(() => validateContributionPercentage(invalid), /between 10 and 100/)
  }
})

test('event links accept safe HTTPS URLs and reject unsafe or malformed values', () => {
  assert.equal(getSafeExternalUrl('https://events.example.org/register'), 'https://events.example.org/register')
  for (const value of ['javascript:alert(1)', 'http://events.example.org', 'https://user:pass@events.example.org', 'not a URL']) {
    assert.equal(getSafeExternalUrl(value), null)
  }
  assert.equal(getSafeExternalUrl(null), null)
})

test('upcoming event query orders future events and relies on active-charity RLS', async () => {
  const service = await read('src/services/charityService.js')
  const page = await read('src/pages/CharityDetailPage.jsx')
  const migration = await read('supabase/migrations/20261022190000_charity_directory_and_events.sql')
  assert.match(service, /\.gte\('event_at', new Date\(\)\.toISOString\(\)\)[\s\S]*?\.order\('event_at'\)/)
  assert.match(page, /getActiveCharityBySlug\(slug\)/)
  assert.match(migration, /event_at >= now\(\)[\s\S]*?charities\.is_active/)
  assert.match(migration, /create policy charity_events_admin_manage[\s\S]*?public\.is_admin\(\)/)
})

test('signup persists a selected charity through the database-validated auth trigger', async () => {
  const migration = await read('supabase/migrations/20261022190000_charity_directory_and_events.sql')
  const authPage = await read('src/pages/AuthPage.jsx')
  const schema = await read('supabase/migrations/20261021170000_initial_schema.sql')
  assert.match(authPage, /selected_charity_id:\s*selectedCharityId/)
  assert.match(migration, /insert into public\.profiles \(id, display_name, role, selected_charity_id\)/)
  assert.match(migration, /new\.raw_user_meta_data ->> 'selected_charity_id'/)
  assert.match(schema, /where id = new\.selected_charity_id and is_active/)
  assert.match(migration, /create policy charities_public_read_active[\s\S]*?using \(is_active\)/)
})

test('events are public only when upcoming for active charities and otherwise admin-managed', async () => {
  const migration = await read('supabase/migrations/20261022190000_charity_directory_and_events.sql')
  assert.match(migration, /alter table public\.charity_events enable row level security/)
  assert.match(migration, /event_at >= now\(\)[\s\S]*?charities\.is_active/)
  assert.match(migration, /create policy charity_events_admin_manage[\s\S]*?public\.is_admin\(\)/)
  assert.match(migration, /event_url ~ '\^https:\/\/'/)
})

test('contribution reporting is aggregated in an admin-guarded database function', async () => {
  const migration = await read('supabase/migrations/20261022190000_charity_directory_and_events.sql')
  const report = await read('src/pages/admin/AdminReportsPage.jsx')
  assert.match(migration, /create function public\.admin_charity_contribution_report\(\)/)
  assert.match(migration, /if not public\.is_admin\(\) then/)
  assert.match(migration, /sum\(contributions\.amount\)/)
  assert.match(migration, /revoke all on function public\.admin_charity_contribution_report\(\)/)
  assert.match(report, /do not independently verify payment settlement/)
})

test('member charity writes use the own profile API and no payment is fabricated', async () => {
  const service = await read('src/services/charityService.js')
  const migration = await read('supabase/migrations/20261021170000_initial_schema.sql')
  const page = await read('src/pages/CharitiesPage.jsx')
  assert.match(service, /\.from\('profiles'\)[\s\S]*?\.eq\('id', authData\.user\.id\)/)
  assert.match(migration, /grant update \(display_name, avatar_url, selected_charity_id, contribution_percentage\)/)
  assert.match(migration, /create policy profiles_update_own/)
  assert.match(page, /No contribution is recorded or charged until verified payment processing is connected/)
  assert.doesNotMatch(service, /charity_contributions|provider_payment_id/)
})
