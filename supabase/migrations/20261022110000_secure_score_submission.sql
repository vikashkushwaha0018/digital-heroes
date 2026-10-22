-- Derive member ownership from the verified Supabase Auth session.
alter table public.scores
  alter column user_id set default auth.uid();

revoke insert on public.scores from authenticated;
grant insert (score_date, stableford_points) on public.scores to authenticated;

create trigger scores_retain_latest_five_after_date_edit
  after update of score_date on public.scores
  for each row execute function public.retain_latest_five_scores();

create function public.admin_add_score(
  p_user_id uuid,
  p_score_date date,
  p_stableford_points integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_score_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges are required'
      using errcode = 'insufficient_privilege';
  end if;

  if p_user_id is null then
    raise exception 'A member account is required'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_score_date is null then
    raise exception 'A golf round date is required'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_stableford_points is null or p_stableford_points not between 1 and 45 then
    raise exception 'Stableford points must be a whole number from 1 to 45'
      using errcode = 'check_violation';
  end if;

  insert into public.scores (user_id, score_date, stableford_points)
  values (p_user_id, p_score_date, p_stableford_points)
  returning id into inserted_score_id;

  return inserted_score_id;
end;
$$;

revoke all on function public.admin_add_score(uuid, date, integer) from public, anon;
grant execute on function public.admin_add_score(uuid, date, integer) to authenticated;
