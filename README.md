# Digital Heroes

A React and Vite application for Digital Heroes. It includes Supabase email/password authentication, a role-protected admin workspace, member golf score submission, subscription status and draw eligibility views, and a server-side Razorpay billing integration that remains unavailable until the owner configures and approves a Razorpay account, plans, and billing terms. Member draw-entry creation and final draw execution remain incomplete.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- A Supabase project for connecting backend services (optional for the initial UI)

## Install

```bash
npm install
```

## Environment setup

Copy the example environment file to a local file:

```powershell
Copy-Item .env.example .env.local
```

Set the values in `.env.local` using the project URL and anon/public key from your Supabase project settings:

```dotenv
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

The app displays a setup notice when these values are missing or the project URL is invalid. Restart the Vite dev server after changing environment variables.

Only use the Supabase anon/public key in this frontend. Never put a service-role key, secret key, or other private credential in a `VITE_` variable or browser code. Keep `.env.local` out of version control.

### Email/password authentication

The `/signup` and `/login` routes use Supabase Auth email/password. The dashboard, golf, charity, and prize routes require a signed-in session and send unauthenticated visitors to login. In the Supabase dashboard, enable Email sign-in and configure the Site URL and allowed redirect URLs for local development and your deployed Vercel domain. If email confirmation is enabled, signup displays a confirmation notice; users can sign in after confirming their address.

The initial database migration must be applied for the Auth user trigger to create a `public.profiles` row at signup. Without the migration, Auth signup may still create an Auth account, but profile-dependent application features are unavailable.

### Admin workspace

- Visit `/admin/login` to sign in with a provisioned Supabase Auth account. The login checks that account's `public.profiles.role`; ordinary users are signed out and denied.
- Protected `/admin/*` routes verify the database profile role. Database RLS and admin-only RPCs/Edge Function authorization remain the actual security boundary; hiding routes or controls is not authorization.
- Admin pages include live PostgreSQL summary/report aggregates, paginated user search via the `admin-users` Edge Function, profile and score management, read-only subscription review, per-draw eligibility review, charity CRUD, monthly draw configuration, winner proof review, and payout status tracking. Draw simulation/publication and payout recording are paused.
- User directory email addresses are returned only by the Edge Function after it verifies the caller's JWT and the database `admin` role. Never expose `SUPABASE_SERVICE_ROLE_KEY` in Vite variables.

After applying migrations, deploy the user directory function:

```powershell
supabase functions deploy admin-users
```

The function uses the Supabase-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` runtime secrets. Do not copy the service-role secret to `.env.local` or Vercel frontend variables.

### Razorpay subscriptions

The member `/subscription` page can use the `razorpay-billing` and `razorpay-webhook` Edge Functions. The additive billing migration has been applied to the currently linked Supabase project. Checkout is deliberately unavailable until an owner has an eligible Razorpay account, creates and approves monthly/yearly plans in Razorpay, decides the number of billing cycles for each subscription, and configures server-only secrets. No price, discount amount, billing term, or successful payment is supplied by the application. The yearly plan is displayed as available only when Razorpay reports an INR price lower than twelve monthly payments. The configured billing-cycle count is required and limited to Razorpay's 100-year maximum (1–1,200 monthly cycles or 1–100 yearly cycles).

The billing function creates the Razorpay subscription from its server-configured plan ID and cycle count. The client can submit only the plan choice; amounts, user ownership, and charity settings are read or validated server-side. Checkout callback signatures are verified on the server but do not activate membership. Only a signature-verified `subscription.charged` webhook with a captured payment, matching plan, price, currency, and billing period can activate the local subscription and create a contribution ledger row. Webhook event IDs and payment IDs are deduplicated. The selected charity and percentage saved on the member profile when the webhook is processed are used for that captured payment.

Razorpay account enablement, recurring mandate availability, plan IDs/prices, total billing-cycle counts, and refund policy require owner/provider approval. The PRD does not specify refund treatment or whether charity preferences should be locked when checkout begins; the current implementation records verified captured payments using the then-current saved preference, while refund events are retained in the webhook inbox but do not reverse contributions or subscription status. Resolve those financial policies before production. The existing eligibility cutoff and cancellation behavior remain unchanged; see the PRD ambiguity notes below.

After reviewing the target project, the deployment commands are:

```powershell
supabase migration list
supabase functions deploy razorpay-billing
supabase functions deploy razorpay-webhook
```

Do not push the already-applied billing migration again. For another environment, review its migration history and preview pending SQL before applying anything. The Edge Functions can be deployed without Razorpay-specific secrets: plan lookup will return unavailable and webhook calls will return `503` until configured. Configure secrets only in Supabase Edge Function secrets, never in `.env.local`, Vite variables, or Vercel frontend configuration:

```powershell
supabase secrets set RAZORPAY_KEY_ID=REPLACE_WITH_KEY_ID RAZORPAY_KEY_SECRET=REPLACE_WITH_KEY_SECRET RAZORPAY_WEBHOOK_SECRET=REPLACE_WITH_WEBHOOK_SECRET RAZORPAY_MONTHLY_PLAN_ID=REPLACE_WITH_MONTHLY_PLAN_ID RAZORPAY_YEARLY_PLAN_ID=REPLACE_WITH_YEARLY_PLAN_ID RAZORPAY_MONTHLY_TOTAL_COUNT=OWNER_APPROVED_CYCLE_COUNT RAZORPAY_YEARLY_TOTAL_COUNT=OWNER_APPROVED_CYCLE_COUNT
```

Replace every placeholder with owner-approved values. Register `https://YOUR_PROJECT_REF.supabase.co/functions/v1/razorpay-webhook` in the Razorpay dashboard using the same webhook secret, and subscribe to the required subscription charge, failure, cancellation, completion, and refund events. Do not expose the webhook secret to the browser. A deployment is not proof of live payment verification; first use provider-approved test mode and verified webhook deliveries, then complete the owner’s production approval process.

## Local development

```bash
npm run dev
```

Open the local URL printed by Vite. The starter checks are:

```bash
npm run lint
npm run build
```

## Deploy to Vercel

1. Push the project to a Git provider and import it into Vercel, or run `npx vercel`.
2. Use the Vite defaults: build command `npm run build` and output directory `dist`.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the Vercel project’s environment variables for each environment that needs Supabase.
4. Deploy. `vercel.json` rewrites client-side routes to the Vite entry point.

## Database migrations

The Level 1 schema is in `supabase/migrations/20261021170000_initial_schema.sql`. It creates the required profiles, subscriptions, scores, charities, draws, draw entries, prize pools, winners, and charity contribution tables, enables RLS, creates a private `winner-proofs` Storage bucket, and adds score-retention and winner-review helpers. The admin RPCs, immutable published-draw protections, and draw-publishing rules are in `supabase/migrations/20261021230000_admin_publish_draw.sql`. Score ownership restrictions are in `supabase/migrations/20261022110000_secure_score_submission.sql`. The eligibility display and initial cutoff check are in `supabase/migrations/20261022120000_subscription_draw_eligibility.sql`; `supabase/migrations/20261022130000_consistent_subscription_eligibility.sql` centralizes subscription selection for eligibility, subscriber counts, member status, and admin user search. `supabase/migrations/20261022150000_summary_subscription_count.sql` updates the dashboard summary to use that same snapshot count. `supabase/migrations/20261022190000_charity_directory_and_events.sql` adds public read access only for active charity listings, upcoming public events, signup charity persistence, and a database guard against featuring inactive charities. `supabase/migrations/20261022200000_pause_draw_publication_pending_rules.sql` revokes execution of the draw-publishing RPC. The proposed, not-yet-applied `supabase/migrations/20261023010000_pause_direct_draw_publication.sql` also blocks direct insertion or update of a draw into `published`; this closes the direct-table-update path left available to admins by the original table-management RLS policy. The applied `supabase/migrations/20261022210000_razorpay_billing.sql` adds provider plan/event tracking and a service-role-only, idempotent webhook processor; it does not modify golf rules. The proposed, not-yet-applied `supabase/migrations/20261023020000_verified_prize_pool_accounting.sql` adds a trusted captured-payment/refund ledger, an unset-by-default admin funding percentage, and admin-only auditable pool calculations. The Razorpay webhook change that records ledger evidence must be deployed only after this migration is applied. No sample charities are seeded; directory entries should be real, reviewed organizations.

Install the [Supabase CLI](https://supabase.com/docs/guides/cli), then log in and link this project once:

```powershell
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase migration list
supabase db push --dry-run
supabase db push
```

`supabase db push --dry-run` previews pending migrations. Review the linked project and migration list before a real push; do not apply migrations to production until the project owner approves the target and SQL. For a local Supabase stack, run `supabase start` and `supabase db reset`; reset applies local migrations to the local database. Do not put a database password or service-role key in frontend environment variables.

### Schema and access notes

- New Auth users receive a `user` profile through a database trigger; clients cannot set a profile role. Users can read their own profile and update only display name, avatar URL, selected active charity, and contribution percentage. The percentage is constrained to 10–100.
- Scores are unique by user and date, limited to Stableford values 1–45, and database triggers retain the latest five dates after inserts and date edits. Adding a duplicate user/date is rejected by PostgreSQL.
- Member score submissions derive `user_id` from `auth.uid()` through the database column default; authenticated clients can insert only the score date and points. The additive score security migration also provides an admin-only `admin_add_score` function for the admin score editor.
- Subscriptions represent `monthly` or `yearly` plans and their lifecycle/payment period. Users can read only their own subscriptions; trusted payment processing or admins manage them.
- The member `/subscription` page reads the database-selected current subscription plus historical records and scheduled/open draw eligibility. It offers Razorpay Checkout only when server-side provider plans, credentials, cycle counts, and a valid saved charity preference are configured; callback verification alone never activates membership. The same database selection/status function powers admin filters, counts, and eligibility. The deterministically selected row is the latest period start not after the evaluation instant (ties: newest `created_at`, then ID); when none has started, the earliest future period is returned. An `active` record with missing/inverted dates is `invalid_period`; one starting in the future is shown as `pending`; one ending before the evaluation instant is `expired`. The interval end is currently inclusive (`period_end >= evaluation_time`) to preserve the existing draw-publisher behavior. Ordinary members cannot write subscription records under the existing RLS policies.
- The actual Level 1 PRD is `C:\Users\Lenovo\Downloads\Digital Heroes PRD (Level 1).pdf`, pages 5–6. It requires subscription lifecycle (renewal, cancellation, lapsed state), real-time status checks, monthly/yearly plans, and a fixed subscription portion for the prize pool. It does **not** define an eligibility instant, cancellation effectiveness before the paid period end, or precedence for overlapping subscription records. Product-owner approval is required for those policy decisions:
  - **Eligibility cutoff:** options include subscription active when entries open, active at draw close (the current implementation, inherited from the existing publisher), or active for a specified billing/month period. Opening-time checks can exclude people who subscribe before close; close-time checks can include later subscribers; month-period rules need an exact timezone and date boundary.
  - **Cancellation:** current behavior rejects a stored `canceled` record immediately, even when `cancel_at_period_end` is true and its period end is later. An alternative is to keep eligibility through the paid period when cancellation is scheduled for period end; that would admit members the present code excludes. The cancellation status/event and `cancel_at_period_end` flag need a product decision.
  - **Overlapping records:** current deterministic selection uses the latest period start not after the evaluation instant, then latest creation timestamp and ID; if no period has started, it selects the earliest future period, then an undated record only if there are no dated records. This prevents an older active record from overriding a newer cancellation/expiry row. The PRD does not specify overlap behavior; selecting any active overlapping record instead could allow older status to continue qualifying.
  - **Payment and prize pool:** the PRD calls for a discounted yearly price and a fixed portion of subscription fees to fund the pool, but gives neither the price/discount nor the portion. Those values and the verified payment events that activate subscriptions require approval/configuration; no amounts or successful payments are fabricated.
- The implementation checks status on the subscription/dashboard views and at draw publication, but does not yet gate every authenticated route/request on a live subscription check. The PRD's platform-wide access gate remains incomplete.
- Until those decisions are approved, the implementation preserves the prior draw publisher's cutoff: the selected subscription record must have stored status `active`, valid non-null period dates, and cover the configured `draws.closes_at` instant, including equality at period end. A stored `canceled` record does not qualify even if `cancel_at_period_end` is true and its period end is later. The selection rule prevents an older active record from overriding a more recently started cancellation/expiry record; this selection behavior is a deterministic implementation safeguard, not an explicit PRD rule.
- `get_draw_eligibility` is read-only and does not create a `draw_entries` record. `draw_entries` remains admin-managed, and the existing unique index allows at most one entry per member/draw.
- Razorpay checkout and webhook processing code is present but remains blocked until the owner configures approved plans, cycle counts, secrets, and an eligible account, reviews and applies the pending migration, and deploys the functions. Until then the plan UI fails closed and no subscription is activated. See the Razorpay setup section above.
- Contribution records are a ledger: subscription-linked contributions must be at least the recorded percentage of that subscription fee and use its currency. User clients cannot write ledger rows directly.
- The public `/charities` directory searches active listings and can filter featured causes; `/charities/:slug` shows the public charity profile and upcoming events. Signup stores a selected active charity through Auth metadata, then the database trigger validates it against the active charity table. Members may update their own selected charity and contribution preference through the existing profile RLS policy; the current schema limits that preference to 10–100%.
- Admin → Charity Management retains CRUD for charity content and now manages upcoming events. Public event reads are restricted by RLS to future events for active charities; event writes require the database-backed admin role. Featured charity selections are shown deterministically by name and inactive charities are never displayed publicly.
- Admin → Reports includes ledger totals by charity, contribution type, and currency through an admin-guarded database function. The report deliberately labels these as recorded ledger rows; it cannot certify settlement because there is no verified payment webhook.
- The current member directory request explicitly selects public fields, filters to active entries, sorts, and caps the result at 200. The previously reported `Gateway time-out` / `Failed to fetch` cannot be attributed to a repository query: the old member route was only a placeholder and made no charity request, and no browser network trace or Supabase logs were available. The new query path is implemented but still requires browser/live-Supabase validation after the migration is applied.
- Charity selection and contribution percentage are preferences, not payment records. No contribution row is created by signup, profile updates, or charity pages. Subscription contribution rows are written only by the trusted webhook processor after a captured payment is verified; independent donations are not implemented. Images are currently managed by HTTPS URL; Supabase Storage upload is not configured.
- Draw setup/results, entry creation/management, prize pools, charities, and winner administration are admin-only. Users can read only their own entries and winnings; published draw results and their prize pools are readable to authenticated users. A unique index permits at most one entry per user per draw; ordinary user entry submission remains disabled until the draw rules are approved.
- Winner proof images are stored privately under `winner-proofs/<user-uuid>/<winner-uuid>/<filename>`. A winner can upload/read their own proof; call `submit_winner_proof(winner_uuid, storage_path)` after upload to attach or resubmit it. Admins use `review_winner` for verification. `record_winner_payout` is explicitly blocked until payout operations are approved.
- Admin checks use the database `profiles.role`, not frontend visibility. The Supabase service-role key bypasses RLS and must only be used in trusted server-side processing, never Vite/browser code.

### Safe admin provisioning

1. Create the intended administrator through Supabase Auth, verify the account, and confirm its email and UUID in the Supabase dashboard or SQL editor.
2. As the project owner in the Supabase SQL editor (not from the browser), promote that exact verified UUID:

   ```sql
   update public.profiles
   set role = 'admin'
   where id = 'REPLACE_WITH_VERIFIED_AUTH_USER_UUID'
     and role = 'user';
   ```

3. Verify the affected row and admin role. Keep the bootstrap operation restricted to trusted project owners; do not promote users based only on client metadata or email submitted by an untrusted caller.
4. Once an initial admin exists, authenticated admins may use `select public.set_profile_role('USER_UUID', 'admin');` to grant or revoke admin access. Audit these changes and protect admin accounts with MFA. Ordinary users cannot update `role`.

### Testing Row Level Security

Test with two verified test accounts (A and B) and sample records created by a trusted admin or local seed setup. For a quick SQL-editor check, replace the placeholder with account A's UUID:

```sql
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'ACCOUNT_A_UUID', true);

select id, role from public.profiles;
-- Only account A's profile should be visible.
select count(*) from public.scores where user_id = 'ACCOUNT_B_UUID';
-- Must be 0, even when B has scores.
select count(*) from public.winners where user_id = 'ACCOUNT_B_UUID';
-- Must be 0, even when B has winners.

rollback;
```

Repeat with account B, then test attempted writes in separate rolled-back transactions: changing A's `role` must fail with a column privilege error; inserting a draw entry or changing a prize pool as an ordinary user must affect zero rows or be denied by RLS. Confirm A can read/update their allowed profile fields and scores but cannot see B's private rows. Finally, switch to the admin account and verify admin-only operations and the `review_winner` RPC; `record_winner_payout` must fail while payout recording is paused. These checks validate database authorization, independent of frontend buttons.

## Draw-rule ambiguity and MVP interpretation used by admin tools

The actual Level 1 PRD specifies random or Stableford-score-frequency-weighted draws and 5-, 4-, and 3-number prize tiers, but it does **not** specify the number universe, how many numbers each entry contains, how entries are generated, whether a subscriber gets one or multiple entries, the eligibility/subscription cutoff, or whether a 5-number result also qualifies for lower tiers. It also does not define weighting, rounding of split prizes, draw timing, or how an unclaimed jackpot's currency/period is carried forward. These choices can change who wins; obtain product-owner approval before running a live draw.

**Existing provisional behavior (not approved):** previous admin tools permitted one entry per subscriber per month, five distinct picks from 1–45, five distinct drawn numbers, highest-tier-only matches, and subscription active at the configured close time. This behavior may affect who wins and is not asserted to be PRD policy. The admin UI no longer runs simulations or publishes, the client publication helpers now fail closed, and `20261022200000_pause_draw_publication_pending_rules.sql` revokes direct RPC execution. The newly proposed `20261023010000_pause_direct_draw_publication.sql` is required to also block direct admin table updates that mark a draw published. Verify both migration records in the target project's migration history before relying on database-level publication protection.

The member `/prizes` page reads scheduled/open/published draws and only displays results when the row is marked published. It reports the configured entry window and a display-only window state; this does not create an entry or set eligibility. It loads entries and winnings scoped to the authenticated member and relies on existing RLS. Prize pool amounts are queried only for published draws. The schema has no explicit draw-date field, so the page labels the date as not configured and separately reports `published_at` for published outcomes. The database enforces the 40% / 35% / 25% tier allocations, and only the five-number pool permits rollover.

Admin Draw Management can create monthly draft periods, edit an existing period's entry-window dates, review current status and member subscription eligibility, and inspect prize-pool accounting. The proposed accounting migration adds a verified webhook payment ledger, excludes non-live/test/unknown-mode and payments with pending refunds, nets completed partial refunds, separates currencies, calculates whole-minor-unit tier allocations, and stores append-only calculation revisions with source payment IDs and amounts plus rollover provenance. The approved 10% funding rate is seeded and subsequent changes require the protected admin RPC and are kept in an immutable audit log. Direct authenticated writes to `prize_pools` and `winners` are revoked; approved admin RPCs manage configuration, snapshots, and derived pool rows. A pre-publication snapshot is required; post-publication calculations use the snapshot's percentage and reject changed payment inputs. Published results and member prize amounts remain protected by the existing publication pause. Webhook subscription processing and pool-ledger recording use one service-role-only transaction so failures roll back together; the Edge Function verifies the raw-body signature before invoking it.

**Approved funding interpretation:** the product owner has approved funding the prize pool with 10% of eligible, verified subscription revenue. This implements the approved revenue basis rather than Section 07's active-subscriber-count wording; a subscriber-count formula would require a separate per-subscriber valuation and is not used. The additive accounting migration seeds 10% and writes admin-only changes to an immutable audit table. Payment attribution remains the UTC month of the verified Razorpay charge event; using covered billing periods instead would require a separate product decision.

**Other prize-pool accounting limits and decisions:** processed partial refunds reduce eligible revenue by their exact minor-unit amount; a fully refunded payment contributes zero. A payment with a pending refund is excluded until that refund reaches a terminal state; failed refunds do not reduce revenue. This refund treatment is a conservative accounting interpretation and should be ratified with the payment policy. Refund amounts are checked against the captured total, and refund status cannot regress from processed or failed. Rollover is sourced from the latest finalized prior draw snapshot for that currency, so a month without an eligible draw does not consume or discard the jackpot; the first pool starts without opening rollover. Lower-tier unclaimed totals are recorded but no disposition is selected. Tier allocation uses largest-remainder minor-unit rounding, with ties resolved in 5-, 4-, then 3-number order. An amount calculated from captured revenue is not evidence that funds have been segregated or transferred to a prize account. Winner allocations, payouts, and closing rollover remain unavailable until publication and completed winner verification; the member page hides an individual award amount until all winner checks in that published draw are resolved. Publication and payout recording remain blocked.

The PRD mentions algorithmic selection weighted by score frequency, but does not define which scores/numbers are counted or how scores map to candidate draw numbers. The exact score-to-number mapping, number universe, entry count and generation, match treatment, eligibility cutoff, draw timing, pool funding, and rollover currency/period all require product-owner approval before final draw execution. Neither random nor algorithmic simulation is currently permitted. A Stableford score is not a draw entry. Score submission does not itself create a draw entry or assert subscription eligibility.

**Still required before production:** resolve payment-period attribution and lower-tier unclaimed-funds disposition; review and apply `20261023020000_verified_prize_pool_accounting.sql` before deploying its updated webhook and admin client; implement member entry submission only after remaining draw rules are approved; complete Razorpay account, plan, cycle-count, and charity-preference setup and configure the deployed integration; verify that publication-guard migrations are applied to the target project; restore publication and payout permissions only through a separately approved implementation; run real Supabase RLS/function tests; and independently review draw fairness, payout, and financial controls.

### Golf scores

Members can submit and edit Stableford scores from `/golf`. Dates are stored as SQL `date` values (`YYYY-MM-DD`), so no browser timezone conversion is applied. PostgreSQL enforces one score per user/date and 1–45 points. The migration derives the inserting member ID from the authenticated Supabase session and restricts member inserts to date and score columns. A concurrent duplicate insert is rejected by the unique constraint. The PRD explicitly requires retaining only the latest five scores, so older rows are removed automatically after inserts and date edits; a backdated round that falls outside those latest five is reported as not retained.

Run the focused validation tests with `npm test`. After linking the Supabase project, apply the additive database security migration with `supabase db push`; no service-role key or new Edge Function is needed for member score entry. Test account isolation and database behavior using the score/RLS verification steps below and two real authenticated users.

Manual score/RLS verification:

1. Sign in as member A and submit valid scores of `1` and `45` on two different round dates. Confirm both dates and points appear in descending date order.
2. Try empty points, `0`, `46`, `1.5`, and text; each must be rejected by the form. Select an impossible date (or enter an invalid date through devtools); date validation must reject it.
3. Submit another score for a date already used by A. PostgreSQL's `(user_id, score_date)` unique constraint must reject it; choose Edit on the existing row to change it instead.
4. Add scores on distinct dates until there are six. Confirm the oldest date is removed and only the latest five remain. Add an older backdated score and confirm the UI reports that it was not retained.
5. Sign in as member B and submit a score on the same date A used. B's submission should work. B's score list must not show A's rows.
6. As a diagnostic, use an authenticated PostgREST/API request from A to insert a score payload containing `user_id: B_UUID`. It must fail because authenticated members do not have insert permission on `user_id`; omitting `user_id` should use the session identity. The RLS policy remains an additional ownership check.
7. Repeat a duplicate insert concurrently for A/date; at most one request may succeed. The other should return a unique-constraint error.
8. Sign out and submit a request without an access token; it must fail. In the app, `/golf` redirects to `/login`.
9. In Admin → User Management, open A and B. Confirm each member's latest scores are visible under the matching account; a member without scores shows the empty state. Admin score edits should reject duplicate dates. Admin adding a score uses the admin-only `admin_add_score` RPC.
10. Try calling `admin_add_score` as a regular user; it must return an insufficient-privilege error. Confirm existing login, user search, and charity pages still behave as before. Draw simulation and publication remain intentionally paused.

### Subscription and draw eligibility

The member route `/subscription` shows stored monthly/yearly subscription records and eligibility for configured scheduled/open draws. It does not offer payment actions. The eligibility RPC checks the subscription period at each draw's close time; it is not a draw entry. Admins can review members and reasons in Admin → Draw Management and subscription periods in Admin → User Management. Subscription activation and cancellation must come from trusted server-side payment processing or an authorized database operation, not a member browser request.

The PRD is available at `C:\Users\Lenovo\Downloads\Digital Heroes PRD (Level 1).pdf`. It requires subscription lifecycle support, but leaves the exact eligibility instant and cancellation-before-period-end behavior unspecified. The code currently uses the existing active-at-draw-close rule and treats stored `canceled` status as ineligible. Product-owner approval is required before changing either rule. The yearly plan must be discounted per the PRD, but no amount or discount percentage is specified, so checkout remains disabled until pricing and payment configuration are approved.

After reviewing the additive migrations, apply them to the intended Supabase project (do not run against production until the migration contents and target are approved):

```powershell
supabase db push
```

Deploy the updated `admin-users` Edge Function after applying the migration; it calls `admin_subscription_snapshot` to use the same subscription selection as database counts and eligibility:

```powershell
supabase functions deploy admin-users
```

Manual verification with two normal member accounts and one admin:

1. Create a test draw with a configured closing time and status `scheduled` or `open`. With an active monthly or yearly record covering that exact instant, the member route should show eligible by subscription.
2. Test no subscription, `pending`, `past_due`, `canceled`, `expired`, an active period ending before close, and an active period starting after close. Each must show ineligible with a reason. A canceled record remains ineligible under the current behavior, pending product-owner decision.
3. Give a member overlapping subscription records: an older active row and newer canceled/expired row. Confirm the newer relevant billing period is selected; the older active row must not override it. Confirm future periods do not override a period already in progress.
4. Create draws for different periods and check that each eligibility result uses that draw's own `closes_at`. At an instant equal to period end, the current rule includes the subscription; one instant after must not.
5. As member A, call `get_draw_eligibility` for a visible draw and confirm only A's row is returned. Attempt to query member B's record or use the private `is_member_eligible_for_draw` function directly; access must be denied.
6. As member A, attempt to insert/update/delete a subscription or create/update a draw entry through the Supabase client; RLS must deny it. Confirm the unique `(draw_id, user_id)` index rejects duplicate entries if an administrator creates the same member/draw twice.
7. As admin, inspect a draw's paginated eligibility list and member subscription details. For a draw closing at the current test instant, confirm `admin_active_subscriber_count` equals the count of eligible member rows; invalid/missing dates must count as neither active nor eligible.
8. Repeat the checks with Supabase unavailable or the migration not applied; the page must show an error rather than reporting eligibility as successful.
9. Submit and review a golf score; confirm member login, admin login, user search, and draw management still work.

These are manual verification instructions, not claims of live Supabase testing. The migration has not been applied by this implementation task.

### Charity feature verification

After applying the charity migration to a reviewed non-production Supabase project:

1. Open `/charities` while signed out and confirm only active charities are shown; search and Featured only should filter the list.
2. Open a charity detail page, verify its public description and upcoming events, then deactivate the charity as admin and confirm it disappears from public pages.
3. Create a new member account and choose a charity. Confirm the profile stores that selection. Attempt a crafted signup using an inactive or invalid charity ID; the database trigger must reject it.
4. As a member, change the charity and contribution percentage from `/charities`. Confirm 10% and 100% are accepted by the existing schema, values outside that range fail, and another member's profile cannot be changed.
5. As an administrator, create/edit/delete a future event and confirm member/public users cannot write event rows. Confirm past events do not appear on public detail pages.
6. Feature multiple active charities and verify the dashboard spotlight chooses the first three alphabetically. Attempt to feature an inactive charity; the database trigger must reject it.
7. Open Admin → Reports and confirm contribution rows are grouped by charity, type, and currency. The report describes ledger records only and must not be interpreted as payment settlement.
8. Confirm no charity page or signup action creates a contribution or subscription payment. Real contributions and independent donations remain unavailable until provider checkout, signed webhook verification, approved pricing, and server-side ledger writes are implemented.

These are verification steps, not claims of live Supabase testing. The charity migration has not been applied by this implementation task.

### Member prize-draw verification

1. Sign in as a member and open `/prizes`. Confirm the page lists only scheduled, open, and published draws visible under the existing draws RLS policy; an empty table shows an empty state.
2. For scheduled/open draws, confirm the displayed eligibility and reason match `/subscription` and the existing `get_draw_eligibility` RPC. Eligibility must not create an entry.
3. Confirm entry history and winnings show only records belonging to the signed-in member. Repeat with a second member and verify the first member's records do not appear.
4. Confirm pool amounts and winning numbers are absent for non-published draws. For a published draw, verify the result is the stored administrator-published `results` JSON and pool amounts come from the published draw's `prize_pools`.
5. The current schema has no scheduled draw date separate from the entry window or `published_at`; the page reports that draw date as not configured rather than inferring one.
6. Run the pending `20261022200000_pause_draw_publication_pending_rules.sql` migration only after reviewing it and confirming the linked target. It revokes all client/service-role execution of `admin_publish_draw`; the admin UI and browser helper are already disabled, but direct RPC invocation remains possible until this database migration is applied.
7. Do not re-grant publication execution until product owners approve number mapping/universe, entry generation and count, match treatment, eligibility cutoff and cancellation behavior, draw timing, pool funding, and rollover handling. Once approved, implement those decisions and test the server-side draw path before restoring publication.

These are manual verification instructions, not claims of live Supabase testing. No draw migration was applied during this implementation task.
