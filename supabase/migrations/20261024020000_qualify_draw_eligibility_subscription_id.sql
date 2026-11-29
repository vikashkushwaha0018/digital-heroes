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
        when eligibility_rows.member_eligible then 'Active subscription covers the draw closing time.'
        when eligibility_rows.subscription_id is null then 'No subscription record is available.'
        when eligibility_rows.effective_status = 'invalid_period' then 'Subscription billing-period dates are incomplete or invalid.'
        when eligibility_rows.effective_status = 'canceled' then 'Subscription is canceled.'
        when eligibility_rows.effective_status = 'past_due' then 'Subscription payment is past due.'
        when eligibility_rows.effective_status = 'pending' then 'Subscription is pending or its period has not started.'
        when eligibility_rows.effective_status = 'expired' then 'Subscription period ended before the draw closing time.'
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

notify pgrst, 'reload schema';
