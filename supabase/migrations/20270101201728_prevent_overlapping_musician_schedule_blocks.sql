CREATE OR REPLACE FUNCTION mimur_private.lock_schedule_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
begin
 if not exists (
  select 1 from public.musicians
  where id = new.musician_id and user_id = auth.uid()
 ) then
  raise exception 'Solo puedes bloquear horarios de tu propio perfil.';
 end if;

 -- Serializa las escrituras de agenda y reservas del mismo músico.
 perform 1
 from public.musicians
 where id = new.musician_id
 for update;

 -- Impide que el músico acumule bloqueos duplicados o superpuestos.
 if exists (
  select 1
  from public.musician_schedule_blocks s
  where s.musician_id = new.musician_id
    and s.starts_at < new.ends_at
    and s.ends_at > new.starts_at
 ) then
  raise exception 'Ese horario ya está bloqueado en tu calendario.';
 end if;

 -- Un bloqueo tampoco puede cubrir una contratación activa.
 if exists (
  select 1
  from public.bookings b
  join public.offers o on o.id = b.accepted_offer_id
  join public.event_requests e on e.id = b.event_request_id
  where o.musician_id = new.musician_id
    and b.status in ('pending_confirmation', 'confirmed', 'disputed')
    and e.event_date < new.ends_at
    and e.event_date + make_interval(mins => greatest(1, coalesce(e.duration_minutes, 1440))) > new.starts_at
 ) then
  raise exception 'Ya tienes una reserva en ese horario.';
 end if;

 return new;
end;
$function$;
