grant select on public.charities to anon;

create policy charities_public_read_active
  on public.charities for select to anon
  using (is_active);

create table public.charity_events (
  id uuid primary key default gen_random_uuid(),
  charity_id uuid not null references public.charities(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '',
  event_at timestamptz not null,
  location text,
  event_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint charity_events_url_check check (
    event_url is null or event_url ~ '^https://'
  )
);

create index charity_events_charity_date_idx
  on public.charity_events (charity_id, event_at);

alter table public.charity_events enable row level security;
revoke all on public.charity_events from anon, authenticated;
grant select on public.charity_events to anon, authenticated;
grant insert, update, delete on public.charity_events to authenticated;

create policy charity_events_public_upcoming_active
  on public.charity_events for select to anon
  using (
    event_at >= now()
    and exists (
      select 1 from public.charities
      where charities.id = charity_events.charity_id
        and charities.is_active
    )
  );

create policy charity_events_member_upcoming_active
  on public.charity_events for select to authenticated
  using (
    (
      event_at >= now()
      and exists (
        select 1 from public.charities
        where charities.id = charity_events.charity_id
          and charities.is_active
      )
    )
    or (select public.is_admin())
  );

create policy charity_events_admin_manage
  on public.charity_events for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create trigger charity_events_set_updated_at
  before update on public.charity_events
  for each row execute function public.set_updated_at();

create function public.prevent_inactive_featured_charity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_featured and not new.is_active then
    raise exception 'Only an active charity can be featured'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger charities_validate_featured_active
  before insert or update of is_active, is_featured on public.charities
  for each row execute function public.prevent_inactive_featured_charity();

create function public.admin_charity_contribution_report()
returns table (
  charity_id uuid,
  charity_name text,
  contribution_type text,
  currency text,
  record_count bigint,
  total_amount numeric
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    contributions.charity_id,
    charities.name,
    contributions.contribution_type,
    contributions.currency,
    count(*)::bigint,
    sum(contributions.amount)::numeric
  from public.charity_contributions as contributions
  join public.charities as charities on charities.id = contributions.charity_id
  group by
    contributions.charity_id,
    charities.name,
    contributions.contribution_type,
    contributions.currency
  order by charities.name, contributions.contribution_type, contributions.currency;
end;
$$;

revoke all on function public.admin_charity_contribution_report()
  from public, anon, authenticated;
grant execute on function public.admin_charity_contribution_report()
  to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role, selected_charity_id)
  values (
    new.id,
    nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 100), ''),
    'user',
    nullif(new.raw_user_meta_data ->> 'selected_charity_id', '')::uuid
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
