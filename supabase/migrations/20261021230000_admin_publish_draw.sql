create function public.admin_dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  summary jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;

  select jsonb_build_object(
    'total_users', (select count(*) from public.profiles),
    'active_subscribers', (
      select count(distinct user_id)
      from public.subscriptions
      where status = 'active'
        and (current_period_end is null or current_period_end > now())
    ),
    'prize_pool_by_currency', coalesce((
      select jsonb_agg(jsonb_build_object('currency', totals.currency, 'total', totals.total))
      from (
        select currency, sum(total_amount) as total
        from public.prize_pools
        group by currency
      ) as totals
    ), '[]'::jsonb),
    'contributions_by_currency', coalesce((
      select jsonb_agg(jsonb_build_object('currency', totals.currency, 'total', totals.total))
      from (
        select currency, sum(amount) as total
        from public.charity_contributions
        group by currency
      ) as totals
    ), '[]'::jsonb),
    'upcoming_draw', (
      select jsonb_build_object(
        'id', id,
        'period_start', period_start,
        'period_end', period_end,
        'status', status,
        'draw_type', draw_type
      )
      from public.draws
      where period_start >= date_trunc('month', now())::date
        and status in ('draft', 'scheduled', 'open', 'closed')
      order by period_start
      limit 1
    ),
    'pending_verifications', (
      select count(*) from public.winners
      where verification_status = 'pending'
    ),
    'pending_payouts', (
      select count(*) from public.winners
      where payout_status = 'pending' and verification_status = 'approved'
    ),
    'winner_counts', (
      select jsonb_build_object(
        'total', count(*),
        'pending_verification', count(*) filter (where verification_status = 'pending'),
        'approved', count(*) filter (where verification_status = 'approved'),
        'rejected', count(*) filter (where verification_status = 'rejected'),
        'paid', count(*) filter (where payout_status = 'paid')
      )
      from public.winners
    ),
    'draws_by_status', coalesce((
      select jsonb_agg(jsonb_build_object('status', totals.status, 'count', totals.total))
      from (
        select status, count(*) as total
        from public.draws
        group by status
      ) as totals
    ), '[]'::jsonb),
    'user_growth_by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', totals.month, 'count', totals.total) order by totals.month)
      from (
        select date_trunc('month', created_at)::date as month, count(*) as total
        from public.profiles
        where created_at >= date_trunc('month', now()) - interval '11 months'
        group by date_trunc('month', created_at)::date
      ) as totals
    ), '[]'::jsonb),
    'contributions_by_month', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', totals.month,
        'currency', totals.currency,
        'total', totals.total
      ) order by totals.month)
      from (
        select date_trunc('month', created_at)::date as month, currency, sum(amount) as total
        from public.charity_contributions
        where created_at >= date_trunc('month', now()) - interval '11 months'
        group by date_trunc('month', created_at)::date, currency
      ) as totals
    ), '[]'::jsonb)
  )
  into summary;

  return summary;
end;
$$;

revoke all on function public.admin_dashboard_summary() from public, anon;
grant execute on function public.admin_dashboard_summary() to authenticated;

create function public.admin_stableford_frequency()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  distribution jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'stableford_points', grouped.stableford_points,
    'frequency', grouped.frequency
  )), '[]'::jsonb)
  into distribution
  from (
    select stableford_points, count(*) as frequency
    from public.scores
    group by stableford_points
  ) as grouped;

  return distribution;
end;
$$;

revoke all on function public.admin_stableford_frequency() from public, anon;
grant execute on function public.admin_stableford_frequency() to authenticated;

create unique index draw_entries_one_entry_per_user_draw
  on public.draw_entries (draw_id, user_id);

create function public.protect_published_draw()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'published' then
    raise exception 'Published draw results are immutable'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger draws_protect_published
  before update or delete on public.draws
  for each row execute function public.protect_published_draw();

create function public.protect_finalized_draw_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  current_draw_id uuid;
begin
  current_draw_id := case when tg_op = 'DELETE' then old.draw_id else new.draw_id end;
  if tg_op = 'UPDATE' and old.draw_id <> new.draw_id then
    raise exception 'An entry cannot be moved to another draw'
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1
    from public.draws
    where id = current_draw_id and status in ('closed', 'published')
  ) then
    raise exception 'Entries cannot be changed after a draw is closed'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger draw_entries_protect_finalized
  before insert or update or delete on public.draw_entries
  for each row execute function public.protect_finalized_draw_entry();

create function public.protect_published_prize_pool()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  current_draw_id uuid;
begin
  current_draw_id := case when tg_op = 'DELETE' then old.draw_id else new.draw_id end;
  if exists (
    select 1
    from public.draws
    where id = current_draw_id and status = 'published'
  ) then
    raise exception 'Prize pools for published draws are immutable'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger prize_pools_protect_published
  before insert or update or delete on public.prize_pools
  for each row execute function public.protect_published_prize_pool();

revoke insert, update, delete on public.winners from authenticated;
grant select on public.winners to authenticated;

create function public.admin_publish_draw(p_draw_id uuid, p_numbers integer[])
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
    if not exists (
      select 1
      from public.subscriptions
      where user_id = entry_record.user_id
        and status = 'active'
        and current_period_start is not null
        and current_period_end is not null
        and current_period_start <= target_draw.closes_at
        and current_period_end >= target_draw.closes_at
    ) then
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