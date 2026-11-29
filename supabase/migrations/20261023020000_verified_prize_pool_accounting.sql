create table public.prize_pool_settings (
  id smallint primary key check (id = 1),
  subscription_revenue_percentage numeric(5, 2) not null
    check (subscription_revenue_percentage between 0 and 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

create table public.prize_pool_funding_audit (
  id bigint generated always as identity primary key,
  previous_percentage numeric(5, 2)
    check (previous_percentage is null or previous_percentage between 0 and 100),
  new_percentage numeric(5, 2) not null check (new_percentage between 0 and 100),
  changed_at timestamptz not null default now(),
  changed_by uuid,
  change_source text not null check (change_source in ('migration_seed', 'admin_rpc'))
);

create function public.prevent_prize_pool_funding_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Prize pool funding audit records are immutable'
    using errcode = 'check_violation';
  return null;
end;
$$;

create trigger prize_pool_funding_audit_immutable
  before update or delete on public.prize_pool_funding_audit
  for each row execute function public.prevent_prize_pool_funding_audit_mutation();

alter table public.prize_pool_settings enable row level security;
revoke all on public.prize_pool_settings from public, anon, authenticated;
alter table public.prize_pool_funding_audit enable row level security;
revoke all on public.prize_pool_funding_audit from public, anon, authenticated;

insert into public.prize_pool_settings (
  id, subscription_revenue_percentage, updated_by
)
values (1, 10, null);

insert into public.prize_pool_funding_audit (
  previous_percentage, new_percentage, changed_by, change_source
)
values (null, 10, null, 'migration_seed');

create table public.razorpay_verified_payments (
  provider_payment_id text primary key,
  provider_event_id text not null unique references public.razorpay_webhook_events(provider_event_id),
  subscription_id uuid not null references public.subscriptions(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  billing_period_start timestamptz not null,
  billing_period_end timestamptz not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  paid_at timestamptz not null,
  payment_mode text not null check (payment_mode in ('live', 'test', 'unknown')),
  constraint razorpay_verified_payment_period_check
    check (billing_period_end > billing_period_start)
);

create table public.razorpay_verified_refunds (
  provider_refund_id text primary key,
  provider_payment_id text not null
    references public.razorpay_verified_payments(provider_payment_id) on delete restrict,
  provider_event_id text not null unique references public.razorpay_webhook_events(provider_event_id),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending', 'processed', 'failed')),
  event_at timestamptz not null
);

create index razorpay_verified_payments_paid_at_currency_idx
  on public.razorpay_verified_payments (paid_at, currency);
create index razorpay_verified_refunds_payment_idx
  on public.razorpay_verified_refunds (provider_payment_id);

alter table public.razorpay_verified_payments enable row level security;
alter table public.razorpay_verified_refunds enable row level security;
revoke all on public.razorpay_verified_payments from public, anon, authenticated;
revoke all on public.razorpay_verified_refunds from public, anon, authenticated;

create table public.prize_pool_calculation_runs (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references public.draws(id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  revision integer not null check (revision > 0),
  funding_percentage numeric(5, 2) not null
    check (funding_percentage between 0 and 100),
  payment_count integer not null check (payment_count >= 0),
  refunded_payment_count integer not null check (refunded_payment_count >= 0),
  excluded_non_live_payment_count integer not null
    check (excluded_non_live_payment_count >= 0),
  revenue_minor bigint not null check (revenue_minor >= 0),
  funding_minor bigint not null check (funding_minor >= 0),
  opening_rollover_minor bigint not null check (opening_rollover_minor >= 0),
  opening_rollover_source_run_id uuid references public.prize_pool_calculation_runs(id),
  source_payment_ids jsonb not null check (jsonb_typeof(source_payment_ids) = 'array'),
  source_payment_details jsonb not null
    check (jsonb_typeof(source_payment_details) = 'array'),
  source_winner_snapshot jsonb not null check (jsonb_typeof(source_winner_snapshot) = 'array'),
  tier_details jsonb not null check (jsonb_typeof(tier_details) = 'array'),
  winner_allocations jsonb not null check (jsonb_typeof(winner_allocations) = 'array'),
  paid_out_minor bigint not null check (paid_out_minor >= 0),
  outcome_finalized boolean not null,
  closing_rollover_minor bigint check (closing_rollover_minor is null or closing_rollover_minor >= 0),
  unclaimed_lower_tiers_minor bigint
    check (unclaimed_lower_tiers_minor is null or unclaimed_lower_tiers_minor >= 0),
  calculated_at timestamptz not null default now(),
  calculated_by uuid references public.profiles(id) on delete set null,
  constraint prize_pool_calculation_run_unique unique (draw_id, currency, revision)
);

create index prize_pool_calculation_latest_idx
  on public.prize_pool_calculation_runs (draw_id, currency, revision desc);

alter table public.prize_pool_calculation_runs enable row level security;
revoke all on public.prize_pool_calculation_runs from public, anon, authenticated;

alter table public.prize_pools
  drop constraint prize_pools_one_tier_per_draw;
alter table public.prize_pools
  add constraint prize_pools_one_tier_currency_per_draw unique (draw_id, tier, currency);

revoke insert, update, delete on public.prize_pools from authenticated;
revoke insert, update, delete on public.winners from authenticated;
grant select on public.winners to authenticated;

create function public.allocate_prize_pool_minor(p_total_minor bigint)
returns table (tier text, allocated_minor bigint)
language sql
immutable
set search_path = ''
as $$
  with tier_rates(tier, rate, priority) as (
    values
      ('five_number'::text, 40::bigint, 1),
      ('four_number'::text, 35::bigint, 2),
      ('three_number'::text, 25::bigint, 3)
  ),
  base_amounts as (
    select
      tier,
      priority,
      floor(p_total_minor::numeric * rate / 100)::bigint as base_minor,
      mod(p_total_minor::numeric * rate, 100) as remainder
    from tier_rates
  ),
  ranked as (
    select
      tier,
      priority,
      base_minor,
      row_number() over (order by remainder desc, priority) as remainder_rank,
      p_total_minor - sum(base_minor) over () as remaining_minor
    from base_amounts
  )
  select
    tier,
    base_minor + case when remainder_rank <= remaining_minor then 1 else 0 end
  from ranked
  order by priority;
$$;

revoke all on function public.allocate_prize_pool_minor(bigint)
  from public, anon, authenticated;

create function public.admin_set_prize_pool_funding_percentage(p_percentage numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_percentage numeric(5, 2);
begin
  if not public.is_admin() then
    raise exception 'Administrator access required'
      using errcode = 'insufficient_privilege';
  end if;
  if p_percentage is null or p_percentage < 0 or p_percentage > 100
    or p_percentage <> round(p_percentage, 2)
  then
    raise exception 'Funding percentage must be between 0 and 100 with at most two decimal places'
      using errcode = 'invalid_parameter_value';
  end if;

  select settings.subscription_revenue_percentage
  into previous_percentage
  from public.prize_pool_settings as settings
  where settings.id = 1
  for update;
  if not found then
    raise exception 'Prize-pool funding configuration is missing'
      using errcode = 'check_violation';
  end if;

  if previous_percentage = p_percentage then
    return;
  end if;

  insert into public.prize_pool_settings (id, subscription_revenue_percentage, updated_by)
  values (1, p_percentage, auth.uid())
  on conflict (id) do update
  set subscription_revenue_percentage = excluded.subscription_revenue_percentage,
      updated_at = now(),
      updated_by = excluded.updated_by;

  insert into public.prize_pool_funding_audit (
    previous_percentage, new_percentage, changed_by, change_source
  )
  values (previous_percentage, p_percentage, auth.uid(), 'admin_rpc');
end;
$$;

create function public.admin_get_prize_pool_funding_percentage()
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  funding_percentage numeric(5, 2);
begin
  if not public.is_admin() then
    raise exception 'Administrator access required'
      using errcode = 'insufficient_privilege';
  end if;

  select settings.subscription_revenue_percentage
  into funding_percentage
  from public.prize_pool_settings as settings
  where settings.id = 1;
  return funding_percentage;
end;
$$;

create function public.admin_get_prize_pool_funding_audit()
returns table (
  id bigint,
  previous_percentage numeric(5, 2),
  new_percentage numeric(5, 2),
  changed_at timestamptz,
  changed_by uuid,
  change_source text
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
  select audit.id, audit.previous_percentage, audit.new_percentage,
    audit.changed_at, audit.changed_by, audit.change_source
  from public.prize_pool_funding_audit as audit
  order by audit.id desc
  limit 50;
end;
$$;

create function public.record_razorpay_pool_payment(p_event_id text, p_payload jsonb, p_payment_mode text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  payment_entity jsonb := p_payload -> 'payload' -> 'payment' -> 'entity';
  subscription_entity jsonb := p_payload -> 'payload' -> 'subscription' -> 'entity';
  subscription_row public.subscriptions%rowtype;
  payment_id text := payment_entity ->> 'id';
  amount_minor bigint;
  period_start timestamptz;
  period_end timestamptz;
  payment_time timestamptz;
  existing_payment public.razorpay_verified_payments%rowtype;
  refund_entity jsonb := p_payload -> 'payload' -> 'refund' -> 'entity';
  refund_id text := refund_entity ->> 'id';
  refund_payment_id text := refund_entity ->> 'payment_id';
  refund_amount_minor bigint;
  refund_status text;
  refund_time timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required'
      using errcode = 'insufficient_privilege';
  end if;
  if p_event_id is null or p_payment_mode is null
    or p_payment_mode not in ('live', 'test', 'unknown')
    or not exists (
      select 1 from public.razorpay_webhook_events
      where provider_event_id = p_event_id
        and event_type = p_payload ->> 'event'
    )
  then
    raise exception 'Verified webhook event is required'
      using errcode = 'invalid_parameter_value';
  end if;

  if p_payload ->> 'event' = 'subscription.charged' then
    if payment_entity ->> 'status' is distinct from 'captured'
      or payment_id is null
      or payment_entity ->> 'amount' !~ '^[0-9]+$'
      or payment_entity ->> 'currency' is null
      or subscription_entity ->> 'id' is null
      or (
        payment_entity ->> 'subscription_id' is not null
        and payment_entity ->> 'subscription_id' is distinct from subscription_entity ->> 'id'
      )
      or subscription_entity ->> 'current_start' !~ '^[0-9]+$'
      or subscription_entity ->> 'current_end' !~ '^[0-9]+$'
      or p_payload ->> 'created_at' !~ '^[0-9]+$'
    then
      raise exception 'Captured payment details are incomplete or invalid'
        using errcode = 'check_violation';
    end if;

    select * into subscription_row
    from public.subscriptions
    where provider = 'razorpay'
      and provider_subscription_id = subscription_entity ->> 'id';
    if not found then
      raise exception 'No local subscription matches the captured payment'
        using errcode = 'foreign_key_violation';
    end if;

    amount_minor := (payment_entity ->> 'amount')::bigint;
    period_start := pg_catalog.to_timestamp((subscription_entity ->> 'current_start')::double precision);
    period_end := pg_catalog.to_timestamp((subscription_entity ->> 'current_end')::double precision);
    payment_time := pg_catalog.to_timestamp((p_payload ->> 'created_at')::double precision);
    if payment_entity ->> 'currency' is distinct from subscription_row.currency
      or subscription_entity ->> 'plan_id' is distinct from subscription_row.provider_plan_id
      or amount_minor::numeric <> subscription_row.amount * 100
      or period_end <= period_start
    then
      raise exception 'Captured payment does not match the configured subscription'
        using errcode = 'check_violation';
    end if;

    insert into public.razorpay_verified_payments (
      provider_payment_id, provider_event_id, subscription_id, user_id,
      billing_period_start, billing_period_end, amount_minor, currency, paid_at, payment_mode
    )
    values (
      payment_id, p_event_id, subscription_row.id, subscription_row.user_id,
      period_start, period_end, amount_minor, subscription_row.currency, payment_time, p_payment_mode
    )
    on conflict (provider_payment_id) do nothing;

    select * into existing_payment
    from public.razorpay_verified_payments
    where provider_payment_id = payment_id;
    if existing_payment.subscription_id <> subscription_row.id
      or existing_payment.user_id <> subscription_row.user_id
      or existing_payment.amount_minor <> amount_minor
      or existing_payment.currency <> subscription_row.currency
      or existing_payment.billing_period_start <> period_start
      or existing_payment.billing_period_end <> period_end
      or existing_payment.payment_mode <> p_payment_mode
      or existing_payment.paid_at <> payment_time
    then
      raise exception 'Payment ID was previously recorded with conflicting details'
        using errcode = 'unique_violation';
    end if;
    return jsonb_build_object('recorded', true, 'duplicate', existing_payment.provider_event_id <> p_event_id);
  end if;

  if p_payload ->> 'event' in ('refund.created', 'refund.processed', 'refund.failed') then
    if refund_id is null
      or refund_payment_id is null
      or refund_entity ->> 'amount' !~ '^[0-9]+$'
      or refund_entity ->> 'currency' is null
      or p_payload ->> 'created_at' !~ '^[0-9]+$'
    then
      raise exception 'Processed refund details are incomplete or invalid'
        using errcode = 'check_violation';
    end if;

    if p_payload ->> 'event' = 'refund.processed'
      and refund_entity ->> 'status' is distinct from 'processed'
    then
      raise exception 'Refund processed event does not contain a processed refund'
        using errcode = 'check_violation';
    end if;
    if p_payload ->> 'event' = 'refund.failed'
      and refund_entity ->> 'status' is distinct from 'failed'
    then
      raise exception 'Refund failed event does not contain a failed refund'
        using errcode = 'check_violation';
    end if;

    refund_status := case
      when refund_entity ->> 'status' in ('processed', 'failed') then refund_entity ->> 'status'
      else 'pending'
    end;
    refund_amount_minor := (refund_entity ->> 'amount')::bigint;
    refund_time := pg_catalog.to_timestamp((p_payload ->> 'created_at')::double precision);
    select * into existing_payment
    from public.razorpay_verified_payments
    where provider_payment_id = refund_payment_id
    for update;
    if not found or existing_payment.currency <> refund_entity ->> 'currency' then
      raise exception 'Refund does not match a recorded captured payment'
        using errcode = 'foreign_key_violation';
    end if;

    insert into public.razorpay_verified_refunds (
      provider_refund_id, provider_payment_id, provider_event_id,
      amount_minor, currency, status, event_at
    )
    values (
      refund_id, refund_payment_id, p_event_id, refund_amount_minor,
      refund_entity ->> 'currency', refund_status, refund_time
    )
    on conflict (provider_refund_id) do update
    set provider_event_id = case
          when excluded.event_at >= public.razorpay_verified_refunds.event_at
            then excluded.provider_event_id
          else public.razorpay_verified_refunds.provider_event_id
        end,
        status = case
      when excluded.status = 'processed'
        or public.razorpay_verified_refunds.status = 'processed'
        then 'processed'
      when excluded.status = 'failed'
        or public.razorpay_verified_refunds.status = 'failed'
        then 'failed'
      else 'pending'
    end,
    event_at = greatest(public.razorpay_verified_refunds.event_at, excluded.event_at);

    if not exists (
      select 1 from public.razorpay_verified_refunds as refunds
      where refunds.provider_refund_id = refund_id
        and refunds.provider_payment_id = refund_payment_id
        and refunds.amount_minor = refund_amount_minor
        and refunds.currency = refund_entity ->> 'currency'
    ) then
      raise exception 'Refund ID was previously recorded with conflicting details'
        using errcode = 'unique_violation';
    end if;

    if (
      select coalesce(sum(refunds.amount_minor), 0)
      from public.razorpay_verified_refunds as refunds
      where refunds.provider_payment_id = refund_payment_id
        and refunds.status in ('pending', 'processed')
    ) > (
      select payments.amount_minor from public.razorpay_verified_payments as payments
      where payments.provider_payment_id = refund_payment_id
    ) then
      raise exception 'Recorded refunds exceed the captured payment amount'
        using errcode = 'check_violation';
    end if;
    return jsonb_build_object('refund_recorded', true);
  end if;

  return jsonb_build_object('ignored', true);
end;
$$;

create function public.process_razorpay_webhook_with_pool_accounting(
  p_event_id text,
  p_event_type text,
  p_payload jsonb,
  p_payment_mode text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_result jsonb;
  accounting_result jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required'
      using errcode = 'insufficient_privilege';
  end if;

  event_result := public.process_razorpay_webhook(p_event_id, p_event_type, p_payload);
  if event_result ->> 'duplicate' = 'true' then
    return event_result;
  end if;
  accounting_result := public.record_razorpay_pool_payment(p_event_id, p_payload, p_payment_mode);
  return jsonb_build_object(
    'event_processing', event_result,
    'pool_accounting', accounting_result
  );
end;
$$;

create function public.admin_get_draw_prize_pool_snapshot(p_draw_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  funding_percentage numeric(5, 2);
  snapshots jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required'
      using errcode = 'insufficient_privilege';
  end if;

  select settings.subscription_revenue_percentage
  into funding_percentage
  from public.prize_pool_settings as settings
  where settings.id = 1;

  select coalesce(jsonb_agg(to_jsonb(latest) order by latest.currency), '[]'::jsonb)
  into snapshots
  from (
    select distinct on (runs.currency) runs.*
    from public.prize_pool_calculation_runs as runs
    where runs.draw_id = p_draw_id
    order by runs.currency, runs.revision desc
  ) as latest;

  return jsonb_build_object(
    'configured', funding_percentage is not null,
    'funding_percentage', funding_percentage,
    'snapshots', snapshots
  );
end;
$$;

create function public.member_draw_winner_finalization(p_draw_ids uuid[])
returns table (draw_id uuid, finalized boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select draws.id,
    not exists (
      select 1
      from public.winners as pending_winners
      where pending_winners.draw_id = draws.id
        and pending_winners.verification_status = 'pending'
    ) as finalized
  from public.draws
  where draws.id = any(coalesce(p_draw_ids, '{}'::uuid[]))
    and draws.status = 'published'
    and exists (
      select 1
      from public.winners as member_winners
      where member_winners.draw_id = draws.id
        and member_winners.user_id = (select auth.uid())
    );
$$;

create function public.admin_calculate_draw_prize_pool(p_draw_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  draw_row public.draws%rowtype;
  funding_percentage numeric(5, 2);
  currency_row record;
  existing_pool_run record;
  revenue_minor bigint;
  refunded_count integer;
  non_live_count integer;
  funding_minor bigint;
  opening_rollover bigint;
  five_allocation bigint;
  four_allocation bigint;
  three_allocation bigint;
  five_winner_count integer;
  four_winner_count integer;
  three_winner_count integer;
  five_distributable bigint;
  four_distributable bigint;
  three_distributable bigint;
  five_paid bigint;
  four_paid bigint;
  three_paid bigint;
  tier_details jsonb;
  winner_allocations jsonb;
  closing_rollover bigint;
  lower_unclaimed bigint;
  source_payment_ids jsonb;
  source_payment_details jsonb;
  source_winner_snapshot jsonb;
  rollover_source_run_id uuid;
  rollover_source_payment_ids jsonb;
  rollover_source_payment_details jsonb;
  rollover_source_winner_snapshot jsonb;
  rollover_outcome_finalized boolean;
  previous_period_start date;
  previous_period_end date;
  previous_draw_id uuid;
  outcome_is_final boolean;
  calculation_percentage numeric(5, 2);
  revision_number integer;
  paid_out bigint;
  created_run record;
  period_start_at timestamptz;
  period_end_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required'
      using errcode = 'insufficient_privilege';
  end if;
  select * into draw_row from public.draws where id = p_draw_id for update;
  if not found then
    raise exception 'Draw not found' using errcode = 'foreign_key_violation';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(78201923);
  select settings.subscription_revenue_percentage
  into funding_percentage
  from public.prize_pool_settings as settings
  where settings.id = 1
  for share;
  if funding_percentage is null then
    return jsonb_build_object(
      'configured', false,
      'funding_percentage', null,
      'snapshots', '[]'::jsonb
    );
  end if;

  lock table public.razorpay_verified_payments, public.razorpay_verified_refunds,
    public.winners
    in share mode;
  period_start_at := draw_row.period_start::timestamp at time zone 'UTC';
  period_end_at := (draw_row.period_end + 1)::timestamp at time zone 'UTC';

  for currency_row in
    select currency from (
      select payments.currency
      from public.razorpay_verified_payments as payments
      where payments.paid_at >= period_start_at
        and payments.paid_at < period_end_at
      union
      select previous.currency
      from public.prize_pool_calculation_runs as previous
      join public.draws as previous_draw on previous_draw.id = previous.draw_id
      where previous_draw.period_start < draw_row.period_start
        and previous_draw.status <> 'cancelled'
        and previous.revision = (
          select max(prior.revision)
          from public.prize_pool_calculation_runs as prior
          where prior.draw_id = previous.draw_id and prior.currency = previous.currency
        )
      union
      select previous_pool.currency
      from public.prize_pools as previous_pool
      join public.draws as previous_draw on previous_draw.id = previous_pool.draw_id
      where previous_draw.period_start < draw_row.period_start
        and previous_draw.status <> 'cancelled'
      union
      select current_run.currency
      from public.prize_pool_calculation_runs as current_run
      where current_run.draw_id = p_draw_id
        and current_run.revision = (
          select max(latest.revision)
          from public.prize_pool_calculation_runs as latest
          where latest.draw_id = current_run.draw_id and latest.currency = current_run.currency
        )
    ) as currencies
    order by currency
  loop
    select coalesce(sum(
      payments.amount_minor - coalesce((
        select sum(refunds.amount_minor)
        from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status = 'processed'
      ), 0)
    ), 0)::bigint
    into revenue_minor
    from public.razorpay_verified_payments as payments
    where payments.currency = currency_row.currency
      and payments.paid_at >= period_start_at
      and payments.paid_at < period_end_at
      and payments.payment_mode = 'live'
      and not exists (
        select 1 from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status = 'pending'
      );

    select count(*)::integer
    into refunded_count
    from public.razorpay_verified_payments as payments
    where payments.currency = currency_row.currency
      and payments.paid_at >= period_start_at
      and payments.paid_at < period_end_at
      and exists (
        select 1 from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status in ('pending', 'processed')
      );

    select count(*)::integer
    into non_live_count
    from public.razorpay_verified_payments as payments
    where payments.currency = currency_row.currency
      and payments.paid_at >= period_start_at
      and payments.paid_at < period_end_at
      and payments.payment_mode <> 'live';

    select previous.closing_rollover_minor,
      previous.id,
      previous.source_payment_ids,
      previous.source_payment_details,
      previous.source_winner_snapshot,
      previous.outcome_finalized,
      previous_draw.period_start,
      previous_draw.period_end,
      previous_draw.id
    into opening_rollover, rollover_source_run_id, rollover_source_payment_ids,
      rollover_source_payment_details,
      rollover_source_winner_snapshot, rollover_outcome_finalized,
      previous_period_start, previous_period_end, previous_draw_id
    from public.draws as previous_draw
    left join lateral (
      select runs.id, runs.closing_rollover_minor, runs.source_payment_ids,
        runs.source_payment_details,
        runs.source_winner_snapshot, runs.outcome_finalized
      from public.prize_pool_calculation_runs as runs
      where runs.draw_id = previous_draw.id
        and runs.currency = currency_row.currency
      order by runs.revision desc
      limit 1
    ) as previous on true
    where previous_draw.period_start < draw_row.period_start
      and previous_draw.status <> 'cancelled'
      and (
        exists (
          select 1 from public.prize_pools as prior_pools
          where prior_pools.draw_id = previous_draw.id
            and prior_pools.currency = currency_row.currency
        )
        or previous.id is not null
      )
    order by previous_draw.period_start desc
    limit 1;
    if found then
      if rollover_source_run_id is null then
        raise exception 'The previous eligible draw has no accounting snapshot for this currency; resolve its rollover before continuing'
          using errcode = 'check_violation';
      end if;
      if not coalesce(rollover_outcome_finalized, false)
        or opening_rollover is null
      then
        raise exception 'Finalize the previous eligible draw before carrying its jackpot rollover'
          using errcode = 'check_violation';
      end if;

      select coalesce(jsonb_agg(payments.provider_payment_id order by payments.provider_payment_id), '[]'::jsonb)
      into source_payment_ids
      from public.razorpay_verified_payments as payments
      where payments.currency = currency_row.currency
        and payments.paid_at >= previous_period_start::timestamp at time zone 'UTC'
        and payments.paid_at < (previous_period_end + 1)::timestamp at time zone 'UTC'
        and payments.payment_mode = 'live'
        and not exists (
          select 1 from public.razorpay_verified_refunds as refunds
          where refunds.provider_payment_id = payments.provider_payment_id
            and refunds.status = 'pending'
        )
        and payments.amount_minor > coalesce((
          select sum(refunds.amount_minor)
          from public.razorpay_verified_refunds as refunds
          where refunds.provider_payment_id = payments.provider_payment_id
            and refunds.status = 'processed'
        ), 0);

      select coalesce(jsonb_agg(jsonb_build_object(
        'payment_id', payments.provider_payment_id,
        'gross_minor', payments.amount_minor,
        'processed_refund_minor', coalesce((
          select sum(refunds.amount_minor)
          from public.razorpay_verified_refunds as refunds
          where refunds.provider_payment_id = payments.provider_payment_id
            and refunds.status = 'processed'
        ), 0),
        'net_minor', payments.amount_minor - coalesce((
          select sum(refunds.amount_minor)
          from public.razorpay_verified_refunds as refunds
          where refunds.provider_payment_id = payments.provider_payment_id
            and refunds.status = 'processed'
        ), 0)
      ) order by payments.provider_payment_id), '[]'::jsonb)
      into source_payment_details
      from public.razorpay_verified_payments as payments
      where payments.currency = currency_row.currency
        and payments.paid_at >= previous_period_start::timestamp at time zone 'UTC'
        and payments.paid_at < (previous_period_end + 1)::timestamp at time zone 'UTC'
        and payments.payment_mode = 'live'
        and not exists (
          select 1 from public.razorpay_verified_refunds as refunds
          where refunds.provider_payment_id = payments.provider_payment_id
            and refunds.status = 'pending'
        )
        and payments.amount_minor > coalesce((
          select sum(refunds.amount_minor)
          from public.razorpay_verified_refunds as refunds
          where refunds.provider_payment_id = payments.provider_payment_id
            and refunds.status = 'processed'
        ), 0);

      select coalesce(jsonb_agg(jsonb_build_object(
        'id', winners.id,
        'tier', winners.tier,
        'verification_status', winners.verification_status,
        'payout_status', winners.payout_status,
        'payout_reference', winners.payout_reference,
        'paid_at', winners.paid_at,
        'amount_awarded', winners.amount_awarded
      ) order by winners.id), '[]'::jsonb)
      into source_winner_snapshot
      from public.winners as winners
      where winners.draw_id = previous_draw_id;

      if rollover_source_payment_ids is distinct from source_payment_ids
        or rollover_source_payment_details is distinct from source_payment_details
        or rollover_source_winner_snapshot is distinct from source_winner_snapshot
      then
        raise exception 'Recalculate the previous draw after payment or winner changes before carrying rollover'
          using errcode = 'check_violation';
      end if;
      opening_rollover := coalesce(opening_rollover, 0);
    else
      opening_rollover := 0;
      rollover_source_run_id := null;
    end if;

    select coalesce(jsonb_agg(payments.provider_payment_id order by payments.provider_payment_id), '[]'::jsonb)
    into source_payment_ids
    from public.razorpay_verified_payments as payments
    where payments.currency = currency_row.currency
      and payments.paid_at >= period_start_at
      and payments.paid_at < period_end_at
      and payments.payment_mode = 'live'
      and not exists (
        select 1 from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status = 'pending'
      )
      and payments.amount_minor > coalesce((
        select sum(refunds.amount_minor)
        from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status = 'processed'
      ), 0);

    select coalesce(jsonb_agg(jsonb_build_object(
      'payment_id', payments.provider_payment_id,
      'gross_minor', payments.amount_minor,
      'processed_refund_minor', coalesce((
        select sum(refunds.amount_minor)
        from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status = 'processed'
      ), 0),
      'net_minor', payments.amount_minor - coalesce((
        select sum(refunds.amount_minor)
        from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status = 'processed'
      ), 0)
    ) order by payments.provider_payment_id), '[]'::jsonb)
    into source_payment_details
    from public.razorpay_verified_payments as payments
    where payments.currency = currency_row.currency
      and payments.paid_at >= period_start_at
      and payments.paid_at < period_end_at
      and payments.payment_mode = 'live'
      and not exists (
        select 1 from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status = 'pending'
      )
      and payments.amount_minor > coalesce((
        select sum(refunds.amount_minor)
        from public.razorpay_verified_refunds as refunds
        where refunds.provider_payment_id = payments.provider_payment_id
          and refunds.status = 'processed'
      ), 0);

    outcome_is_final := draw_row.status = 'published'
      and not exists (
        select 1 from public.winners as winners
        where winners.draw_id = p_draw_id
          and winners.verification_status = 'pending'
      );

    select * into existing_pool_run
    from public.prize_pool_calculation_runs as runs
    where runs.draw_id = p_draw_id
      and runs.currency = currency_row.currency
    order by runs.revision desc
    limit 1;
    if draw_row.status = 'published' then
      if not found
        or existing_pool_run.source_payment_ids is distinct from source_payment_ids
        or existing_pool_run.source_payment_details is distinct from source_payment_details
      then
        raise exception 'Published draw funding inputs changed or lack a pre-publication snapshot; manual review is required'
          using errcode = 'check_violation';
      end if;
      calculation_percentage := existing_pool_run.funding_percentage;
    else
      calculation_percentage := funding_percentage;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', winners.id,
      'tier', winners.tier,
      'verification_status', winners.verification_status,
      'payout_status', winners.payout_status,
      'payout_reference', winners.payout_reference,
      'paid_at', winners.paid_at,
      'amount_awarded', winners.amount_awarded
    ) order by winners.id), '[]'::jsonb)
    into source_winner_snapshot
    from public.winners as winners
    where winners.draw_id = p_draw_id;

    funding_minor := round(revenue_minor::numeric * calculation_percentage / 100)::bigint;
    select allocated_minor into five_allocation
      from public.allocate_prize_pool_minor(funding_minor) where tier = 'five_number';
    select allocated_minor into four_allocation
      from public.allocate_prize_pool_minor(funding_minor) where tier = 'four_number';
    select allocated_minor into three_allocation
      from public.allocate_prize_pool_minor(funding_minor) where tier = 'three_number';
    five_distributable := five_allocation + opening_rollover;
    four_distributable := four_allocation;
    three_distributable := three_allocation;

    select
      count(*) filter (where winners.tier = 'five_number')::integer,
      count(*) filter (where winners.tier = 'four_number')::integer,
      count(*) filter (where winners.tier = 'three_number')::integer,
      coalesce(sum(round(winners.amount_awarded * 100)) filter (
        where winners.tier = 'five_number' and winners.payout_status = 'paid' and winners.paid_at is not null
      ), 0)::bigint,
      coalesce(sum(round(winners.amount_awarded * 100)) filter (
        where winners.tier = 'four_number' and winners.payout_status = 'paid' and winners.paid_at is not null
      ), 0)::bigint,
      coalesce(sum(round(winners.amount_awarded * 100)) filter (
        where winners.tier = 'three_number' and winners.payout_status = 'paid' and winners.paid_at is not null
      ), 0)::bigint
    into five_winner_count, four_winner_count, three_winner_count,
      five_paid, four_paid, three_paid
    from public.winners as winners
    where winners.draw_id = p_draw_id
      and winners.currency = currency_row.currency
      and winners.verification_status = 'approved'
      and outcome_is_final;

    with tier_values(tier, allocation_percentage, allocation_minor, distributable_minor, winner_count, paid_minor) as (
      values
        ('five_number'::text, 40, five_allocation, five_distributable, five_winner_count, five_paid),
        ('four_number'::text, 35, four_allocation, four_distributable, four_winner_count, four_paid),
        ('three_number'::text, 25, three_allocation, three_distributable, three_winner_count, three_paid)
    )
    select jsonb_agg(jsonb_build_object(
      'tier', tier,
      'allocation_percentage', allocation_percentage,
      'allocation_minor', allocation_minor,
      'distributable_minor', distributable_minor,
      'verified_winner_count', case when outcome_is_final then winner_count else null end,
      'paid_minor', case when outcome_is_final then paid_minor else null end,
      'unclaimed_minor',
        case when outcome_is_final and winner_count = 0 then distributable_minor
          when outcome_is_final then 0 else null end
    ) order by allocation_percentage desc)
    into tier_details
    from tier_values;

    with tier_values(tier, distributable_minor, winner_count) as (
      values
        ('five_number'::text, five_distributable, five_winner_count),
        ('four_number'::text, four_distributable, four_winner_count),
        ('three_number'::text, three_distributable, three_winner_count)
    ),
    eligible_winners as (
      select winners.id, winners.tier, tier_values.distributable_minor, tier_values.winner_count,
        row_number() over (partition by winners.tier order by winners.id) as winner_rank
      from public.winners as winners
      join tier_values on tier_values.tier = winners.tier
      where outcome_is_final
        and winners.draw_id = p_draw_id
        and winners.currency = currency_row.currency
        and winners.verification_status = 'approved'
    ),
    allocations as (
      select id, tier,
        (distributable_minor / winner_count)
          + case when winner_rank <= mod(distributable_minor, winner_count) then 1 else 0 end as amount_minor
      from eligible_winners
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'winner_id', id, 'tier', tier, 'amount_minor', amount_minor
    ) order by tier, id), '[]'::jsonb)
    into winner_allocations
    from allocations;

    closing_rollover := case when not outcome_is_final then null
      when five_winner_count = 0 then five_distributable else 0 end;
    lower_unclaimed := case when not outcome_is_final then null
      else case when four_winner_count = 0 then four_distributable else 0 end
        + case when three_winner_count = 0 then three_distributable else 0 end end;
    paid_out := case when outcome_is_final then five_paid + four_paid + three_paid else 0 end;

    select coalesce(max(runs.revision), 0) + 1
    into revision_number
    from public.prize_pool_calculation_runs as runs
    where runs.draw_id = p_draw_id and runs.currency = currency_row.currency;

    insert into public.prize_pool_calculation_runs (
      draw_id, currency, revision, funding_percentage, payment_count,
      refunded_payment_count, excluded_non_live_payment_count, revenue_minor,
      funding_minor, opening_rollover_minor, opening_rollover_source_run_id,
      source_payment_ids, source_payment_details, source_winner_snapshot,
      tier_details, winner_allocations,
      paid_out_minor, outcome_finalized, closing_rollover_minor,
      unclaimed_lower_tiers_minor, calculated_by
    )
    values (
      p_draw_id, currency_row.currency, revision_number, calculation_percentage,
      (select count(*)::integer from public.razorpay_verified_payments as payments
       where payments.currency = currency_row.currency
         and payments.paid_at >= period_start_at
         and payments.paid_at < period_end_at
         and payments.payment_mode = 'live'
         and not exists (
           select 1 from public.razorpay_verified_refunds as refunds
           where refunds.provider_payment_id = payments.provider_payment_id
             and refunds.status = 'pending'
         )
         and payments.amount_minor > coalesce((
           select sum(refunds.amount_minor)
           from public.razorpay_verified_refunds as refunds
           where refunds.provider_payment_id = payments.provider_payment_id
             and refunds.status = 'processed'
         ), 0)),
      refunded_count, non_live_count, revenue_minor, funding_minor, opening_rollover,
      rollover_source_run_id, source_payment_ids, source_payment_details,
      source_winner_snapshot,
      coalesce(tier_details, '[]'::jsonb), coalesce(winner_allocations, '[]'::jsonb),
      paid_out, outcome_is_final, closing_rollover, lower_unclaimed, auth.uid()
    )
    returning * into created_run;

    if draw_row.status <> 'published' then
      insert into public.prize_pools (
        draw_id, tier, allocation_percentage, allocated_amount, rollover_amount, currency
      )
      values
        (p_draw_id, 'five_number', 40, five_allocation::numeric / 100, opening_rollover::numeric / 100, currency_row.currency),
        (p_draw_id, 'four_number', 35, four_allocation::numeric / 100, 0, currency_row.currency),
        (p_draw_id, 'three_number', 25, three_allocation::numeric / 100, 0, currency_row.currency)
      on conflict (draw_id, tier, currency) do update
      set allocated_amount = excluded.allocated_amount,
          rollover_amount = excluded.rollover_amount,
          updated_at = now();
    end if;
  end loop;

  return public.admin_get_draw_prize_pool_snapshot(p_draw_id);
end;
$$;

revoke all on function public.admin_set_prize_pool_funding_percentage(numeric)
  from public, anon;
revoke all on function public.admin_get_prize_pool_funding_percentage()
  from public, anon;
revoke all on function public.admin_get_prize_pool_funding_audit()
  from public, anon;
revoke all on function public.record_razorpay_pool_payment(text, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.process_razorpay_webhook_with_pool_accounting(text, text, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.admin_get_draw_prize_pool_snapshot(uuid)
  from public, anon;
revoke all on function public.member_draw_winner_finalization(uuid[])
  from public, anon;
revoke all on function public.admin_calculate_draw_prize_pool(uuid)
  from public, anon;

grant execute on function public.admin_set_prize_pool_funding_percentage(numeric)
  to authenticated;
grant execute on function public.admin_get_prize_pool_funding_percentage()
  to authenticated;
grant execute on function public.admin_get_prize_pool_funding_audit()
  to authenticated;
grant execute on function public.record_razorpay_pool_payment(text, jsonb, text)
  to service_role;
grant execute on function public.process_razorpay_webhook_with_pool_accounting(text, text, jsonb, text)
  to service_role;
grant execute on function public.admin_get_draw_prize_pool_snapshot(uuid)
  to authenticated;
grant execute on function public.member_draw_winner_finalization(uuid[])
  to authenticated;
grant execute on function public.admin_calculate_draw_prize_pool(uuid)
  to authenticated;

create or replace function public.record_winner_payout(
  p_winner_id uuid,
  p_reference text default null
)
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

  raise exception 'Winner payouts are paused pending approved draw publication and accounting'
    using errcode = 'check_violation';
end;
$$;

revoke all on function public.record_winner_payout(uuid, text)
  from public, anon;
grant execute on function public.record_winner_payout(uuid, text)
  to authenticated;

notify pgrst, 'reload schema';
