create function public.block_unapproved_draw_publication()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'published' then
    if tg_op = 'INSERT' or old.status is distinct from 'published' then
      raise exception 'Draw publication is disabled until product rules are approved'
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.block_unapproved_draw_publication()
  from public, anon, authenticated;

create trigger draws_block_unapproved_publication
  before insert or update of status, results, published_at on public.draws
  for each row execute function public.block_unapproved_draw_publication();
