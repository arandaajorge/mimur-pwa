create or replace function public.mimur_substitute_commission_quote(p_requester_musician_id uuid)
returns table(paid_this_month integer, commission_bps integer)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_count integer;
begin
  if not exists (
    select 1
    from public.musicians m
    where m.id = p_requester_musician_id
      and m.user_id = (select auth.uid())
      and m.approved is true
  ) then
    raise exception 'Solo el músico solicitante autenticado puede consultar esta tarifa.';
  end if;

  select count(*)::integer
    into v_count
  from public.musician_substitute_requests r
  where r.requester_musician_id = p_requester_musician_id
    and r.paid_at is not null
    and r.paid_at >= (
      date_trunc('month', now() at time zone 'America/Mexico_City')
      at time zone 'America/Mexico_City'
    );

  -- Tres suplencias pagadas sin comisión por mes calendario en CDMX.
  -- A partir de la cuarta, comisión del 10%.
  return query
  select v_count, case when v_count < 3 then 0 else 1000 end;
end;
$function$;

revoke all on function public.mimur_substitute_commission_quote(uuid) from public, anon;
grant execute on function public.mimur_substitute_commission_quote(uuid) to authenticated;
