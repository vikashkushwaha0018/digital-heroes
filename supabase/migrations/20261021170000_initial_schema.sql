-- Digital Heroes Level 1 schema.
-- Draw number selection and entry eligibility are intentionally not implemented here.

create table public.charities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text not null default '',
  website_url text,
  image_url text,
  is_featured boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 100),
  avatar_url text,
  role text not null default 'user' check (role in ('user', 'admin')),
  selected_charity_id uuid references public.charities(id) on delete restrict,
  contribution_percentage numeric(5, 2) not null default 10
    check (contribution_percentage between 10 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_selected_charity_idx on public.profiles (selected_charity_id);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan text not null check (plan in ('monthly', 'yearly')),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'past_due', 'canceled', 'expired')),
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  provider text not null default 'stripe',
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_period_dates_check
    check (
      (current_period_start is null and current_period_end is null)
      or (
        current_period_start is not null
        and current_period_end is not null
        and current_period_end > current_period_start
      )
    ),
  constraint subscriptions_id_user_id_unique unique (id, user_id)
);

create unique index subscriptions_provider_id_unique
  on public.subscriptions (provider, provider_subscription_id)
  where provider_subscription_id is not null;
create index subscriptions_user_status_period_idx
  on public.subscriptions (user_id, status, current_period_end desc);

create table public.scores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  score_date date not null,
  stableford_points integer not null check (stableford_points between 1 and 45),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scores_one_per_user_per_date unique (user_id, score_date)
);

create index scores_user_date_idx on public.scores (user_id, score_date desc);

create table public.draws (
  id uuid primary key default gen_random_uuid(),
  period_start date not null,
  period_end date not null,
  status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'open', 'closed', 'published', 'cancelled')),
  draw_type text not null default 'random'
    check (draw_type in ('random', 'algorithmic')),
  opens_at timestamptz,
  closes_at timestamptz,
  configuration jsonb not null default '{}'::jsonb
    check (jsonb_typeof(configuration) = 'object'),
  results jsonb
    check (results is null or jsonb_typeof(results) = 'object'),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint draws_one_per_month unique (period_start),
  constraint draws_month_period_check
    check (
      extract(day from period_start) = 1
      and period_end = (period_start + interval '1 month')::date - 1
    ),
  constraint draws_window_check
    check (
      (opens_at is null and closes_at is null)
      or (opens_at is not null and closes_at is not null and closes_at > opens_at)
    ),
  constraint draws_published_results_check
    check (
      (
        status = 'published'
        and published_at is not null
        and results is not null
      )
      or (
        status <> 'published'
        and published_at is null
        and results is null
      )
    )
);

create index draws_status_period_idx on public.draws (status, period_start desc);

create table public.draw_entries (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references public.draws(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  entry_data jsonb not null check (jsonb_typeof(entry_data) = 'object'),
  status text not null default 'eligible'
    check (status in ('eligible', 'disqualified', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint draw_entries_id_draw_unique unique (id, draw_id),
  constraint draw_entries_id_user_draw_unique unique (id, user_id, draw_id)
);

create index draw_entries_user_draw_idx on public.draw_entries (user_id, draw_id);
create index draw_entries_draw_status_idx on public.draw_entries (draw_id, status);

create table public.prize_pools (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references public.draws(id) on delete cascade,
  tier text not null check (tier in ('five_number', 'four_number', 'three_number')),
  allocation_percentage numeric(5, 2) not null,
  allocated_amount numeric(12, 2) not null default 0 check (allocated_amount >= 0),
  rollover_amount numeric(12, 2) not null default 0 check (rollover_amount >= 0),
  total_amount numeric(12, 2) generated always as (allocated_amount + rollover_amount) stored,
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prize_pools_one_tier_per_draw unique (draw_id, tier),
  constraint prize_pools_id_draw_tier_unique unique (id, draw_id, tier),
  constraint prize_pools_allocation_check check (
    (tier = 'five_number' and allocation_percentage = 40)
    or (tier = 'four_number' and allocation_percentage = 35)
    or (tier = 'three_number' and allocation_percentage = 25)
  ),
  constraint prize_pools_jackpot_rollover_check
    check (tier = 'five_number' or rollover_amount = 0)
);

create index prize_pools_draw_idx on public.prize_pools (draw_id);

create table public.winners (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references public.draws(id) on delete restrict,
  draw_entry_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete restrict,
  prize_pool_id uuid not null,
  tier text not null check (tier in ('five_number', 'four_number', 'three_number')),
  amount_awarded numeric(12, 2) not null check (amount_awarded >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  proof_status text not null default 'not_submitted'
    check (proof_status in ('not_submitted', 'submitted')),
  proof_storage_path text,
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'approved', 'rejected')),
  verified_at timestamptz,
  payout_status text not null default 'pending' check (payout_status in ('pending', 'paid')),
  payout_reference text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint winners_entry_belongs_to_user_and_draw
    foreign key (draw_entry_id, user_id, draw_id)
    references public.draw_entries (id, user_id, draw_id) on delete restrict,
  constraint winners_pool_matches_draw_and_tier
    foreign key (prize_pool_id, draw_id, tier)
    references public.prize_pools (id, draw_id, tier) on delete restrict,
  constraint winners_proof_path_check check (
    (proof_status = 'not_submitted' and proof_storage_path is null)
    or (proof_status = 'submitted' and proof_storage_path is not null
      and char_length(btrim(proof_storage_path)) > 0)
  ),
  constraint winners_verification_check check (
    verification_status = 'pending'
    or (proof_status = 'submitted' and verified_at is not null)
  ),
  constraint winners_payout_check check (
    (payout_status = 'pending' and paid_at is null)
    or (payout_status = 'paid' and verification_status = 'approved' and paid_at is not null)
  )
);

create index winners_user_status_idx
  on public.winners (user_id, payout_status, verification_status);
create index winners_draw_pool_idx on public.winners (draw_id, prize_pool_id);
create index winners_entry_user_draw_idx
  on public.winners (draw_entry_id, user_id, draw_id);
create index winners_pool_draw_tier_idx
  on public.winners (prize_pool_id, draw_id, tier);

create table public.charity_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  charity_id uuid not null references public.charities(id) on delete restrict,
  subscription_id uuid,
  contribution_type text not null check (contribution_type in ('subscription', 'independent')),
  contribution_percentage numeric(5, 2),
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  provider_payment_id text,
  created_at timestamptz not null default now(),
  constraint charity_contributions_subscription_owner_fk
    foreign key (subscription_id, user_id)
    references public.subscriptions (id, user_id) on delete restrict,
  constraint charity_contributions_type_check check (
    (
      contribution_type = 'subscription'
      and subscription_id is not null
      and contribution_percentage is not null
      and contribution_percentage between 10 and 100
    )
    or (
      contribution_type = 'independent'
      and subscription_id is null
      and contribution_percentage is null
    )
  )
);

create unique index charity_contributions_provider_payment_unique
  on public.charity_contributions (provider_payment_id)
  where provider_payment_id is not null;
create index charity_contributions_user_created_idx
  on public.charity_contributions (user_id, created_at desc);
create index charity_contributions_charity_created_idx
  on public.charity_contributions (charity_id, created_at desc);

create function public.validate_charity_contribution()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  subscription_amount numeric(12, 2);
  subscription_currency text;
begin
  if new.contribution_type = 'subscription' then
    select amount, currency
    into subscription_amount, subscription_currency
    from public.subscriptions
    where id = new.subscription_id and user_id = new.user_id;

    if not found then
      raise exception 'Subscription does not belong to this user'
        using errcode = 'foreign_key_violation';
    end if;
    if new.currency <> subscription_currency then
      raise exception 'Contribution currency must match the subscription currency'
        using errcode = 'check_violation';
    end if;
    if new.amount < round(subscription_amount * new.contribution_percentage / 100, 2) then
      raise exception 'Contribution must be at least the selected percentage of the subscription fee'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger charity_contributions_validate
  before insert or update on public.charity_contributions
  for each row execute function public.validate_charity_contribution();

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 100), ''),
    'user'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id, display_name, role)
select
  users.id,
  nullif(left(btrim(users.raw_user_meta_data ->> 'full_name'), 100), ''),
  'user'
from auth.users as users
on conflict (id) do nothing;

create function public.validate_profile_preferences()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.selected_charity_id is not null and not exists (
    select 1
    from public.charities
    where id = new.selected_charity_id and is_active
  ) then
    raise exception 'Selected charity is not active'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger profiles_validate_preferences
  before insert or update of selected_charity_id, contribution_percentage
  on public.profiles
  for each row execute function public.validate_profile_preferences();

create function public.lock_score_user()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'A score cannot be reassigned to another user'
      using errcode = 'check_violation';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.user_id::text, 0)
  );
  return new;
end;
$$;

create function public.retain_latest_five_scores()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  with ranked_scores as (
    select
      id,
      row_number() over (
        order by score_date desc, created_at desc, id desc
      ) as score_rank
    from public.scores
    where user_id = new.user_id
  )
  delete from public.scores as scores
  using ranked_scores
  where scores.id = ranked_scores.id
    and ranked_scores.score_rank > 5;
  return new;
end;
$$;

create trigger scores_lock_user
  before insert or update of score_date, stableford_points, user_id
  on public.scores
  for each row execute function public.lock_score_user();

create trigger scores_retain_latest_five
  after insert on public.scores
  for each row execute function public.retain_latest_five_scores();

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create function public.set_profile_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;
  if p_role is null or p_role not in ('user', 'admin') then
    raise exception 'Role must be user or admin'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.profiles
  set role = p_role
  where id = p_user_id;

  if not found then
    raise exception 'Profile not found' using errcode = 'no_data_found';
  end if;
end;
$$;

revoke all on function public.set_profile_role(uuid, text) from public, anon;
grant execute on function public.set_profile_role(uuid, text) to authenticated;

create function public.review_winner(p_winner_id uuid, p_approved boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;
  if p_approved is null then
    raise exception 'Approval decision is required'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.winners
  set
    verification_status = case when p_approved then 'approved' else 'rejected' end,
    verified_at = now()
  where id = p_winner_id
    and proof_status = 'submitted'
    and verification_status = 'pending'
    and payout_status = 'pending';

  if not found then
    raise exception 'Winner is missing, already reviewed, or has no submitted proof'
      using errcode = 'no_data_found';
  end if;
end;
$$;

revoke all on function public.review_winner(uuid, boolean) from public, anon;
grant execute on function public.review_winner(uuid, boolean) to authenticated;

create function public.submit_winner_proof(p_winner_id uuid, p_storage_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required'
      using errcode = 'insufficient_privilege';
  end if;
  if p_storage_path is null
    or split_part(p_storage_path, '/', 1) <> auth.uid()::text
    or split_part(p_storage_path, '/', 2) <> p_winner_id::text
    or split_part(p_storage_path, '/', 3) = ''
  then
    raise exception 'Proof path must be inside your winner-specific folder'
      using errcode = 'invalid_parameter_value';
  end if;
  if not exists (
    select 1
    from storage.objects
    where bucket_id = 'winner-proofs' and name = p_storage_path
  ) then
    raise exception 'Uploaded proof file was not found'
      using errcode = 'no_data_found';
  end if;

  update public.winners
  set
    proof_status = 'submitted',
    proof_storage_path = p_storage_path,
    verification_status = 'pending',
    verified_at = null
  where id = p_winner_id
    and user_id = auth.uid()
    and payout_status = 'pending'
    and verification_status in ('pending', 'rejected');

  if not found then
    raise exception 'Winner is missing, belongs to another user, or cannot accept proof'
      using errcode = 'no_data_found';
  end if;
end;
$$;

revoke all on function public.submit_winner_proof(uuid, text) from public, anon;
grant execute on function public.submit_winner_proof(uuid, text) to authenticated;

create function public.record_winner_payout(p_winner_id uuid, p_reference text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;

  update public.winners
  set
    payout_status = 'paid',
    payout_reference = nullif(btrim(p_reference), ''),
    paid_at = now()
  where id = p_winner_id
    and verification_status = 'approved'
    and payout_status = 'pending';

  if not found then
    raise exception 'Winner is missing, not approved, or already paid'
      using errcode = 'no_data_found';
  end if;
end;
$$;

revoke all on function public.record_winner_payout(uuid, text) from public, anon;
grant execute on function public.record_winner_payout(uuid, text) to authenticated;

create trigger charities_set_updated_at
  before update on public.charities
  for each row execute function public.set_updated_at();
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();
create trigger scores_set_updated_at
  before update on public.scores
  for each row execute function public.set_updated_at();
create trigger draws_set_updated_at
  before update on public.draws
  for each row execute function public.set_updated_at();
create trigger draw_entries_set_updated_at
  before update on public.draw_entries
  for each row execute function public.set_updated_at();
create trigger prize_pools_set_updated_at
  before update on public.prize_pools
  for each row execute function public.set_updated_at();
create trigger winners_set_updated_at
  before update on public.winners
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.scores enable row level security;
alter table public.charities enable row level security;
alter table public.draws enable row level security;
alter table public.draw_entries enable row level security;
alter table public.prize_pools enable row level security;
alter table public.winners enable row level security;
alter table public.charity_contributions enable row level security;

grant usage on schema public, storage to authenticated;

create policy profiles_select_own_or_admin
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy profiles_update_own
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) and role = 'user')
  with check (id = (select auth.uid()) and role = 'user');
create policy profiles_admin_manage
  on public.profiles for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy subscriptions_select_own_or_admin
  on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy subscriptions_admin_manage
  on public.subscriptions for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy scores_own_or_admin
  on public.scores for all to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));

create policy charities_read_active_or_admin
  on public.charities for select to authenticated
  using (is_active or (select public.is_admin()));
create policy charities_admin_manage
  on public.charities for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy draws_read_public_status_or_admin
  on public.draws for select to authenticated
  using (
    status in ('scheduled', 'open', 'published')
    or (select public.is_admin())
  );
create policy draws_admin_manage
  on public.draws for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy draw_entries_select_own_or_admin
  on public.draw_entries for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy draw_entries_admin_manage
  on public.draw_entries for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy prize_pools_read_published_or_admin
  on public.prize_pools for select to authenticated
  using (
    exists (
      select 1
      from public.draws
      where draws.id = prize_pools.draw_id
        and draws.status = 'published'
    )
    or (select public.is_admin())
  );
create policy prize_pools_admin_manage
  on public.prize_pools for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy winners_select_own_or_admin
  on public.winners for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy winners_admin_manage
  on public.winners for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy charity_contributions_select_own_or_admin
  on public.charity_contributions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy charity_contributions_admin_manage
  on public.charity_contributions for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

revoke all on table
  public.profiles,
  public.subscriptions,
  public.scores,
  public.charities,
  public.draws,
  public.draw_entries,
  public.prize_pools,
  public.winners,
  public.charity_contributions
from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, avatar_url, selected_charity_id, contribution_percentage)
  on public.profiles to authenticated;

grant select, insert, update, delete on public.subscriptions to authenticated;
grant select, insert, delete on public.scores to authenticated;
grant update (score_date, stableford_points) on public.scores to authenticated;
grant select, insert, update, delete on public.charities to authenticated;
grant select, insert, update, delete on public.draws to authenticated;
grant select, insert, update, delete on public.draw_entries to authenticated;
grant select, insert, update, delete on public.prize_pools to authenticated;
grant select, insert on public.winners to authenticated;
grant select, insert, update, delete on public.charity_contributions to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'winner-proofs',
  'winner-proofs',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy winner_proofs_read_own_or_admin
  on storage.objects for select to authenticated
  using (
    bucket_id = 'winner-proofs'
    and (
      (select public.is_admin())
      or (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and exists (
          select 1
          from public.winners
          where winners.id::text = (storage.foldername(name))[2]
            and winners.user_id = (select auth.uid())
        )
      )
    )
  );

create policy winner_proofs_upload_own_or_admin
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'winner-proofs'
    and (
      (select public.is_admin())
      or (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and exists (
          select 1
          from public.winners
          where winners.id::text = (storage.foldername(name))[2]
            and winners.user_id = (select auth.uid())
            and winners.payout_status = 'pending'
            and winners.verification_status in ('pending', 'rejected')
        )
      )
    )
  );

create policy winner_proofs_update_admin
  on storage.objects for update to authenticated
  using (bucket_id = 'winner-proofs' and (select public.is_admin()))
  with check (bucket_id = 'winner-proofs' and (select public.is_admin()));

create policy winner_proofs_delete_admin
  on storage.objects for delete to authenticated
  using (bucket_id = 'winner-proofs' and (select public.is_admin()));
