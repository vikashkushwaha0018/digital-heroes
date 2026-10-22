create function public.subscription_snapshot_at(p_user_id uuid, p_as_of timestamptz)
returns table (
  subscription_id uuid,
  plan text,
  stored_status text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  effective_status text,
  qualifies boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with selected_subscription as (
    select subscription.*
    from public.subscriptions as subscription
    where subscription.user_id = p_user_id
      and subscription.current_period_start <= p_as_of
    order by
      subscription.current_period_start desc nulls last,
      subscription.created_at desc,
      subscription.id desc
    limit 1
  ),
  future_subscription as (
    select subscription.*
    from public.subscriptions as subscription
    where subscription.user_id = p_user_id
      and subscription.current_period_start > p_as_of
      and not exists (select 1 from selected_subscription)
    order by
      subscription.current_period_start asc,
      subscription.created_at desc,
      subscription.id desc
    limit 1
  ),
  undated_subscription as (
    select subscription.*
    from public.subscriptions as subscription
    where subscription.user_id = p_user_id
      and subscription.current_period_start is null
      and not exists (select 1 from selected_subscription)
      and not exists (select 1 from future_subscription)
    order by subscription.created_at desc, subscription.id desc
    limit 1
  ),
  chosen_subscription as (
    select * from selected_subscription
    union all
    select * from future_subscription
    union all
    select * from undated_subscription
  )
  select
    chosen_subscription.id,
    chosen_subscription.plan,
    chosen_subscription.status,
    chosen_subscription.current_period_start,
    chosen_subscription.current_period_end,
    case
      when chosen_subscription.status = 'active'
        and (
          chosen_subscription.current_period_start is null
          or chosen_subscription.current_period_end is null
          or chosen_subscription.current_period_end <= chosen_subscription.current_period_start
        ) then 'invalid_period'
      when chosen_subscription.status = 'active'
        and chosen_subscription.current_period_start > p_as_of then 'pending'
      when chosen_subscription.status = 'active'
        and chosen_subscription.current_period_end < p_as_of then 'expired'
      else chosen_subscription.status
    end,
    chosen_subscription.status = 'active'
      and chosen_subscription.current_period_start is not null
      and chosen_subscription.current_period_end is not null
      and chosen_subscription.current_period_end > chosen_subscription.current_period_start
      and chosen_subscription.current_period_start <= p_as_of
      and chosen_subscription.current_period_end >= p_as_of
  from chosen_subscription;
$$;

revoke all on function public.subscription_snapshot_at(uuid, timestamptz)
  from public, anon, authenticated;

create or replace function public.is_member_eligible_for_draw(p_user_id uuid, p_draw_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  requesting_user_id uuid := auth.uid();
  target_close timestamptz;
  eligible boolean;
begin
  if requesting_user_id is null then
    raise exception 'Authentication is required'
      using errcode = 'insufficient_privilege';
  end if;
  if p_user_id is distinct from requesting_user_id and not public.is_admin() then
    raise exception 'Members can review only their own draw eligibility'
      using errcode = 'insufficient_privilege';
  end if;

  select closes_at into target_close
  from public.draws
  where id = p_draw_id;

  if not found then
    raise exception 'Draw not found' using errcode = 'no_data_found';
  end if;

  select snapshot.qualifies
  into eligible
  from public.subscription_snapshot_at(p_user_id, target_close) as snapshot;

  return coalesce(eligible, false);
end;
$$;

revoke all on function public.is_member_eligible_for_draw(uuid, uuid)
  from public, anon, authenticated;

create or replace function public.admin_active_subscriber_count()
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  subscriber_count bigint;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;

  select count(*)
  into subscriber_count
  from public.profiles as profile
  cross join lateral public.subscription_snapshot_at(profile.id, now()) as snapshot
  where profile.role = 'user'
    and snapshot.qualifies;

  return subscriber_count;
end;
$$;

revoke all on function public.admin_active_subscriber_count() from public, anon;
grant execute on function public.admin_active_subscriber_count() to authenticated;

create or replace function public.get_draw_eligibility(
  p_draw_id uuid,
  p_page integer default 1,
  p_page_size integer default 20
)
returns table (
  user_id uuid,
  display_name text,
  eligible boolean,
  reason text,
  subscription_id uuid,
  plan text,
  subscription_status text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  requesting_user_id uuid := auth.uid();
  requesting_admin boolean;
  target_draw public.draws%rowtype;
  safe_page integer;
  safe_page_size integer;
begin
  if requesting_user_id is null then
    raise exception 'Authentication is required'
      using errcode = 'insufficient_privilege';
  end if;
  requesting_admin := public.is_admin();

  select * into target_draw
  from public.draws
  where id = p_draw_id;
  if not found then
    raise exception 'Draw not found' using errcode = 'no_data_found';
  end if;
  if not requesting_admin and target_draw.status not in ('scheduled', 'open', 'published') then
    raise exception 'Draw eligibility is not available for this draw'
      using errcode = 'insufficient_privilege';
  end if;

  safe_page := greatest(coalesce(p_page, 1), 1);
  safe_page_size := least(greatest(coalesce(p_page_size, 20), 1), 100);

  return query
  with member_profiles as materialized (
    select profile.id, profile.display_name
    from public.profiles as profile
    where (requesting_admin and profile.role = 'user')
      or profile.id = requesting_user_id
  ),
  eligibility_rows as (
    select
      profile.id as member_id,
      profile.display_name as member_name,
      coalesce(snapshot.qualifies, false) as member_eligible,
      snapshot.subscription_id,
      snapshot.plan as member_plan,
      snapshot.stored_status,
      snapshot.effective_status,
      snapshot.current_period_start as period_start,
      snapshot.current_period_end as period_end
    from member_profiles as profile
    left join lateral public.subscription_snapshot_at(
      profile.id,
      target_draw.closes_at
    ) as snapshot on true
  ),
  explained_rows as (
    select
      eligibility_rows.*,
      case
        when target_draw.closes_at is null then 'Draw closing time is not configured.'
        when member_eligible then 'Active subscription covers the draw closing time.'
        when subscription_id is null then 'No subscription record is available.'
        when effective_status = 'invalid_period' then 'Subscription billing-period dates are incomplete or invalid.'
        when effective_status = 'canceled' then 'Subscription is canceled.'
        when effective_status = 'past_due' then 'Subscription payment is past due.'
        when effective_status = 'pending' then 'Subscription is pending or its period has not started.'
        when effective_status = 'expired' then 'Subscription period ended before the draw closing time.'
        else 'Subscription does not qualify at the draw closing time.'
      end as eligibility_reason
    from eligibility_rows
  )
  select
    explained_rows.member_id,
    explained_rows.member_name,
    explained_rows.member_eligible,
    explained_rows.eligibility_reason,
    explained_rows.subscription_id,
    explained_rows.member_plan,
    coalesce(explained_rows.effective_status, 'none'),
    explained_rows.period_start,
    explained_rows.period_end,
    count(*) over ()
  from explained_rows
  order by explained_rows.member_name nulls last, explained_rows.member_id
  limit safe_page_size
  offset (safe_page::bigint - 1) * safe_page_size;
end;
$$;

revoke all on function public.get_draw_eligibility(uuid, integer, integer)
  from public, anon;
grant execute on function public.get_draw_eligibility(uuid, integer, integer)
  to authenticated;

create function public.get_my_subscription_status()
returns table (
  subscription_id uuid,
  plan text,
  stored_status text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  effective_status text,
  qualifies boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  requesting_user_id uuid := auth.uid();
begin
  if requesting_user_id is null then
    raise exception 'Authentication is required'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select snapshot.subscription_id,
         snapshot.plan,
         snapshot.stored_status,
         snapshot.current_period_start,
         snapshot.current_period_end,
         snapshot.effective_status,
         snapshot.qualifies
  from public.subscription_snapshot_at(requesting_user_id, now()) as snapshot;

  if not found then
    return query
    select null::uuid, null::text, null::text, null::timestamptz,
           null::timestamptz, 'none'::text, false;
  end if;
end;
$$;

revoke all on function public.get_my_subscription_status() from public, anon;
grant execute on function public.get_my_subscription_status() to authenticated;

create function public.admin_subscription_snapshot(p_user_ids uuid[])
returns table (
  user_id uuid,
  subscription_id uuid,
  plan text,
  stored_status text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  effective_status text,
  qualifies boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;
  if p_user_ids is null or cardinality(p_user_ids) > 100 then
    raise exception 'Provide no more than 100 member IDs per request'
      using errcode = 'invalid_parameter_value';
  end if;

  return query
  select requested.user_id,
         snapshot.subscription_id,
         snapshot.plan,
         snapshot.stored_status,
         snapshot.current_period_start,
         snapshot.current_period_end,
         coalesce(snapshot.effective_status, 'none'),
         coalesce(snapshot.qualifies, false)
  from unnest(p_user_ids) as requested(user_id)
  left join lateral public.subscription_snapshot_at(requested.user_id, now()) as snapshot
    on true;
end;
$$;

revoke all on function public.admin_subscription_snapshot(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_subscription_snapshot(uuid[]) to service_role;
grant execute on function public.admin_subscription_snapshot(uuid[]) to authenticated;

create or replace function public.admin_publish_draw(p_draw_id uuid, p_numbers integer[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_draw public.draws%rowtype;
  entry_record record;
  match_count integer;
  entry_count integer := 0;
  winner_count integer := 0;
  pool_record public.prize_pools%rowtype;
  tier_count integer;
  entry_rank integer;
  base_award numeric(12, 2);
  results_snapshot jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;

  if p_numbers is null
    or cardinality(p_numbers) <> 5
    or exists (select 1 from unnest(p_numbers) as numbers(number) where number < 1 or number > 45)
    or (select count(distinct number) from unnest(p_numbers) as numbers(number)) <> 5
  then
    raise exception 'Draw results must contain five distinct numbers from 1 to 45'
      using errcode = 'invalid_parameter_value';
  end if;

  select * into target_draw
  from public.draws
  where id = p_draw_id
  for update;

  if not found then
    raise exception 'Draw not found' using errcode = 'no_data_found';
  end if;
  if target_draw.status <> 'closed' then
    raise exception 'Only a closed draw can be published'
      using errcode = 'check_violation';
  end if;
  if target_draw.opens_at is null or target_draw.closes_at is null then
    raise exception 'Set both entry-open and entry-close times before publishing'
      using errcode = 'check_violation';
  end if;
  if target_draw.closes_at > now() then
    raise exception 'The configured entry window has not closed yet'
      using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.winners where draw_id = p_draw_id) then
    raise exception 'Winner records already exist for this draw'
      using errcode = 'unique_violation';
  end if;
  if (
    select count(*)
    from public.prize_pools
    where draw_id = p_draw_id
      and tier in ('five_number', 'four_number', 'three_number')
  ) <> 3 then
    raise exception 'Configure all three prize tiers before publishing'
      using errcode = 'check_violation';
  end if;

  perform subscription.id
  from public.subscriptions as subscription
  join public.draw_entries as entries
    on entries.user_id = subscription.user_id
  where entries.draw_id = p_draw_id
    and entries.status = 'eligible'
  order by subscription.user_id, subscription.id
  for share of subscription;

  for entry_record in
    select id, user_id, entry_data, created_at
    from public.draw_entries
    where draw_id = p_draw_id and status = 'eligible'
    for update
  loop
    entry_count := entry_count + 1;
    if entry_record.created_at < target_draw.opens_at
      or entry_record.created_at > target_draw.closes_at then
      raise exception 'An eligible entry was created outside the configured entry window'
        using errcode = 'check_violation';
    end if;
    if not public.is_member_eligible_for_draw(entry_record.user_id, p_draw_id) then
      raise exception 'An eligible entry does not have an active subscription at the draw close time'
        using errcode = 'check_violation';
    end if;

    if not coalesce(jsonb_typeof(entry_record.entry_data -> 'numbers') = 'array', false)
      or jsonb_array_length(entry_record.entry_data -> 'numbers') <> 5
    then
      raise exception 'Each eligible entry must contain five numbers in entry_data.numbers'
        using errcode = 'check_violation';
    end if;

    if exists (
      select 1
      from jsonb_array_elements_text(entry_record.entry_data -> 'numbers') as entry_number(value)
      where value !~ '^[0-9]+$'
         or case when value ~ '^[0-9]+$' then value::integer not between 1 and 45 else true end
    ) or (
      select count(distinct value::integer)
      from jsonb_array_elements_text(entry_record.entry_data -> 'numbers') as entry_number(value)
    ) <> 5 then
      raise exception 'Each entry must contain five distinct numbers from 1 to 45'
        using errcode = 'check_violation';
    end if;

    select count(distinct entry_number.value::integer)
    into match_count
    from jsonb_array_elements_text(entry_record.entry_data -> 'numbers') as entry_number(value)
    where entry_number.value::integer = any(p_numbers);

    if match_count >= 3 then
      declare
        selected_tier text := case match_count
          when 5 then 'five_number'
          when 4 then 'four_number'
          else 'three_number'
        end;
      begin
        select * into pool_record
        from public.prize_pools
        where draw_id = p_draw_id and tier = selected_tier;

        select count(*), max(ranked.entry_rank)
        into tier_count, entry_rank
        from (
          select entries.id,
            row_number() over (order by entries.id) as entry_rank
          from public.draw_entries as entries
          where entries.draw_id = p_draw_id
            and entries.status = 'eligible'
            and (
              select count(distinct candidate.value::integer)
              from jsonb_array_elements_text(entries.entry_data -> 'numbers') as candidate(value)
              where candidate.value::integer = any(p_numbers)
            ) = match_count
        ) as ranked
        where ranked.id = entry_record.id;
        base_award := trunc(pool_record.total_amount / tier_count, 2);

        insert into public.winners (
          draw_id,
          draw_entry_id,
          user_id,
          prize_pool_id,
          tier,
          amount_awarded,
          currency
        )
        values (
          p_draw_id,
          entry_record.id,
          entry_record.user_id,
          pool_record.id,
          selected_tier,
          base_award
            + case
                when entry_rank = 1 then pool_record.total_amount - base_award * tier_count
                else 0
              end,
          pool_record.currency
        );
        winner_count := winner_count + 1;
      end;
    end if;
  end loop;

  if entry_count = 0 then
    raise exception 'Cannot publish a draw without eligible entries'
      using errcode = 'check_violation';
  end if;

  select jsonb_build_object(
    'numbers', to_jsonb(p_numbers),
    'draw_type', target_draw.draw_type,
    'published_at', now(),
    'eligible_entry_count', entry_count,
    'winner_count', winner_count,
    'tier_winners', coalesce((
      select jsonb_object_agg(tier, count)
      from (
        select winners.tier, count(*) as count
        from public.winners
        where draw_id = p_draw_id
        group by winners.tier
      ) as totals
    ), '{}'::jsonb)
  )
  into results_snapshot;

  update public.draws
  set status = 'published',
      results = results_snapshot,
      published_at = now()
  where id = p_draw_id;

  return results_snapshot;
end;
$$;

revoke all on function public.admin_publish_draw(uuid, integer[]) from public, anon;
grant execute on function public.admin_publish_draw(uuid, integer[]) to authenticated;
