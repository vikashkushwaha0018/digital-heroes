-- Draw execution remains disabled until product owners approve the entry,
-- number-selection, eligibility-cutoff, and timing rules.
revoke execute on function public.admin_publish_draw(uuid, integer[])
  from public, anon, authenticated, service_role;
