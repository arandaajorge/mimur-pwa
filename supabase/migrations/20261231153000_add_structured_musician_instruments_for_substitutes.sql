-- Structured instrument tags for musician profiles and the Hueso substitute directory.
alter table public.musicians add column if not exists instruments text[] not null default '{}';
drop function if exists public.mimur_substitute_directory();
create function public.mimur_substitute_directory()
returns table(id uuid, artist_name text, genres text[], instruments text[], zone text, service_radius_km integer, repertoire text[], photo_urls text[], video_urls text[], availability text, approximate_latitude double precision, approximate_longitude double precision, substitute_fee_mxn integer, substitute_travel_fee_mxn integer)
language plpgsql stable security definer set search_path = '' as $function$
begin
 if not exists (select 1 from public.musicians own where own.user_id=(select auth.uid()) and own.approved is true) then raise exception 'Esta sección es exclusiva para músicos aprobados.'; end if;
 return query select m.id,m.artist_name,m.genres,m.instruments,m.zone,m.service_radius_km,m.repertoire,m.photo_urls,m.video_urls,m.availability::text,m.public_latitude,m.public_longitude,m.substitute_fee_mxn,m.substitute_travel_fee_mxn from public.musicians m where m.approved is true and m.offers_substitutions is true and m.user_id<>(select auth.uid()) and m.substitute_fee_mxn is not null;
end; $function$;
revoke all on function public.mimur_substitute_directory() from public, anon;
grant execute on function public.mimur_substitute_directory() to authenticated;
