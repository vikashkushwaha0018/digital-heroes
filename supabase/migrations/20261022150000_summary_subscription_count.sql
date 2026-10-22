create or replace function public.admin_dashboard_summary()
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
      select count(*)
      from public.profiles as profile
      cross join lateral public.subscription_snapshot_at(profile.id, now()) as snapshot
      where profile.role = 'user'
        and snapshot.qualifies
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
