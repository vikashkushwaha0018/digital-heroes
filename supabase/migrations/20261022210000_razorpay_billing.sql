alter table public.subscriptions
  add column provider_plan_id text,
  add column last_provider_event_at timestamptz;

create table public.razorpay_webhook_events (
  provider_event_id text primary key check (char_length(provider_event_id) between 1 and 200),
  event_type text not null check (char_length(event_type) between 1 and 100),
  provider_subscription_id text,
  provider_payment_id text,
  occurred_at timestamptz,
  received_at timestamptz not null default now()
);

alter table public.razorpay_webhook_events enable row level security;
revoke all on public.razorpay_webhook_events from public, anon, authenticated;

create index razorpay_webhook_events_subscription_idx
  on public.razorpay_webhook_events (provider_subscription_id, occurred_at desc);

create or replace function public.process_razorpay_webhook(
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  subscription_entity jsonb := p_payload -> 'payload' -> 'subscription' -> 'entity';
  payment_entity jsonb := p_payload -> 'payload' -> 'payment' -> 'entity';
  refund_entity jsonb := p_payload -> 'payload' -> 'refund' -> 'entity';
  provider_subscription_id text;
  provider_payment_id text;
  event_time timestamptz;
  local_subscription public.subscriptions%rowtype;
  member_charity_id uuid;
  member_contribution_percentage numeric(5, 2);
  payment_amount_minor bigint;
  inserted_event_id text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required'
      using errcode = 'insufficient_privilege';
  end if;
  if p_event_id is null or char_length(p_event_id) not between 1 and 200
    or p_event_type is null or char_length(p_event_type) not between 1 and 100
    or jsonb_typeof(p_payload) <> 'object'
    or p_payload ->> 'event' is distinct from p_event_type
    or coalesce(p_payload ->> 'created_at', '') !~ '^[0-9]+$'
  then
    raise exception 'Invalid webhook event'
      using errcode = 'invalid_parameter_value';
  end if;

  provider_subscription_id := coalesce(
    subscription_entity ->> 'id',
    payment_entity ->> 'subscription_id'
  );
  provider_payment_id := coalesce(payment_entity ->> 'id', refund_entity ->> 'payment_id');
  event_time := pg_catalog.to_timestamp((p_payload ->> 'created_at')::double precision);

  insert into public.razorpay_webhook_events (
    provider_event_id,
    event_type,
    provider_subscription_id,
    provider_payment_id,
    occurred_at
  )
  values (
    p_event_id,
    p_event_type,
    provider_subscription_id,
    provider_payment_id,
    event_time
  )
  on conflict (provider_event_id) do nothing
  returning provider_event_id into inserted_event_id;

  if inserted_event_id is null then
    return jsonb_build_object('processed', false, 'duplicate', true);
  end if;

  if p_event_type not in (
    'subscription.charged',
    'subscription.pending',
    'subscription.halted',
    'subscription.cancelled',
    'subscription.completed',
    'subscription.activated',
    'payment.failed',
    'refund.created',
    'refund.processed'
  ) then
    return jsonb_build_object('processed', true, 'ignored', true);
  end if;

  if provider_subscription_id is null then
    return jsonb_build_object('processed', true, 'ignored', true);
  end if;

  select *
  into local_subscription
  from public.subscriptions
  where provider = 'razorpay'
    and provider_subscription_id = process_razorpay_webhook.provider_subscription_id
  for update;
  if not found then
    raise exception 'No local subscription matches this Razorpay event'
      using errcode = 'foreign_key_violation';
  end if;
  if subscription_entity ->> 'id' is not null
    and payment_entity ->> 'subscription_id' is not null
    and subscription_entity ->> 'id' is distinct from payment_entity ->> 'subscription_id'
  then
    raise exception 'Razorpay event contains conflicting subscription references'
      using errcode = 'check_violation';
  end if;

  if local_subscription.last_provider_event_at is not null
    and event_time < local_subscription.last_provider_event_at
  then
    return jsonb_build_object('processed', true, 'ignored', true, 'stale', true);
  end if;

  if p_event_type = 'subscription.charged' then
    if payment_entity ->> 'status' is distinct from 'captured'
      or payment_entity ->> 'id' is null
      or payment_entity ->> 'amount' is null
      or payment_entity ->> 'amount' !~ '^[0-9]+$'
      or payment_entity ->> 'currency' is distinct from local_subscription.currency
      or subscription_entity ->> 'plan_id' is distinct from local_subscription.provider_plan_id
      or subscription_entity ->> 'current_start' is null
      or subscription_entity ->> 'current_end' is null
    then
      raise exception 'Razorpay charge is not captured or does not match the subscription currency'
        using errcode = 'check_violation';
    end if;
    payment_amount_minor := (payment_entity ->> 'amount')::bigint;
    if payment_amount_minor::numeric <> local_subscription.amount * 100
      or subscription_entity ->> 'current_start' !~ '^[0-9]+$'
      or subscription_entity ->> 'current_end' !~ '^[0-9]+$'
    then
      raise exception 'Razorpay charge amount or subscription billing period does not match the configured plan'
        using errcode = 'check_violation';
    end if;
    if pg_catalog.to_timestamp((subscription_entity ->> 'current_end')::double precision)
      <= pg_catalog.to_timestamp((subscription_entity ->> 'current_start')::double precision)
    then
      raise exception 'Razorpay returned an invalid subscription billing period'
        using errcode = 'check_violation';
    end if;

    select selected_charity_id, contribution_percentage
    into member_charity_id, member_contribution_percentage
    from public.profiles
    where id = local_subscription.user_id;
    if member_charity_id is null
      or member_contribution_percentage not between 10 and 100
      or not exists (
        select 1 from public.charities where id = member_charity_id
      )
    then
      raise exception 'Member charity preference is not valid for the verified payment'
        using errcode = 'check_violation';
    end if;

    insert into public.charity_contributions (
      user_id,
      charity_id,
      subscription_id,
      contribution_type,
      contribution_percentage,
      amount,
      currency,
      provider_payment_id
    )
    values (
      local_subscription.user_id,
      member_charity_id,
      local_subscription.id,
      'subscription',
      member_contribution_percentage,
      round((payment_amount_minor::numeric / 100) * member_contribution_percentage / 100, 2),
      local_subscription.currency,
      'razorpay:' || (payment_entity ->> 'id')
    )
    on conflict (provider_payment_id) where provider_payment_id is not null do nothing;

    update public.subscriptions
    set status = 'active',
        current_period_start = pg_catalog.to_timestamp(
          (subscription_entity ->> 'current_start')::double precision
        ),
        current_period_end = pg_catalog.to_timestamp(
          (subscription_entity ->> 'current_end')::double precision
        ),
        last_provider_event_at = event_time
    where id = local_subscription.id;
    return jsonb_build_object('processed', true, 'status', 'active');
  end if;

  if p_event_type = 'subscription.activated' then
    update public.subscriptions
    set last_provider_event_at = event_time
    where id = local_subscription.id;
    return jsonb_build_object('processed', true, 'awaiting_captured_charge', true);
  end if;

  if p_event_type in ('refund.created', 'refund.processed') then
    return jsonb_build_object('processed', true, 'refund_recorded', true);
  end if;

  update public.subscriptions
  set status = case p_event_type
        when 'subscription.pending' then 'pending'
        when 'subscription.halted' then 'past_due'
        when 'subscription.cancelled' then 'canceled'
        when 'subscription.completed' then 'expired'
        when 'payment.failed' then 'past_due'
        else status
      end,
      canceled_at = case
        when p_event_type = 'subscription.cancelled' then event_time
        else canceled_at
      end,
      last_provider_event_at = event_time
  where id = local_subscription.id;

  return jsonb_build_object('processed', true, 'status', p_event_type);
end;
$$;

revoke all on function public.process_razorpay_webhook(text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.process_razorpay_webhook(text, text, jsonb)
  to service_role;
