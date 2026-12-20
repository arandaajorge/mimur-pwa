create table public.musician_schedule_blocks (
 id uuid primary key default gen_random_uuid(),
 musician_id uuid not null references public.musicians(id) on delete cascade,
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 check (isfinite(starts_at) and isfinite(ends_at) and ends_at > starts_at)
);
create index on public.musician_schedule_blocks (musician_id, starts_at);
alter table public.musician_schedule_blocks enable row level security;
revoke all on public.musician_schedule_blocks from anon, authenticated;
grant select, insert, delete on public.musician_schedule_blocks to authenticated;
create policy "Artist reads own blocks" on public.musician_schedule_blocks for select to authenticated
 using (exists (select 1 from public.musicians m where m.id = musician_id and m.user_id = (select auth.uid())));
create policy "Artist creates own blocks" on public.musician_schedule_blocks for insert to authenticated
 with check (exists (select 1 from public.musicians m where m.id = musician_id and m.user_id = (select auth.uid())));
create policy "Artist removes own blocks" on public.musician_schedule_blocks for delete to authenticated
 using (exists (select 1 from public.musicians m where m.id = musician_id and m.user_id = (select auth.uid())));

create schema if not exists mimur_private;
create function mimur_private.check_booking_schedule() returns trigger
 language plpgsql security definer set search_path = '' as $$
declare
 artist uuid;
 event_start timestamptz;
 event_end timestamptz;
begin
 if new.status not in ('pending_confirmation', 'confirmed', 'disputed') then return new; end if;
 if tg_op = 'UPDATE' then
  if old.status in ('pending_confirmation', 'confirmed', 'disputed')
     and old.accepted_offer_id = new.accepted_offer_id
     and old.event_request_id = new.event_request_id then return new; end if;
 end if;
 select o.musician_id, e.event_date,
        e.event_date + make_interval(mins => greatest(1, coalesce(e.duration_minutes, 1440)))
 into strict artist, event_start, event_end
 from public.offers o join public.event_requests e on e.id = new.event_request_id
 where o.id = new.accepted_offer_id;
 perform 1 from public.musicians where id = artist for update;
 if exists (select 1 from public.musician_schedule_blocks s
            where s.musician_id = artist and s.starts_at < event_end and s.ends_at > event_start)
 or exists (
  select 1 from public.bookings b join public.offers o on o.id = b.accepted_offer_id
  join public.event_requests e on e.id = b.event_request_id
  where b.id <> new.id and o.musician_id = artist
  and b.status in ('pending_confirmation', 'confirmed', 'disputed')
  and e.event_date < event_end
  and e.event_date + make_interval(mins => greatest(1, coalesce(e.duration_minutes, 1440))) > event_start
 ) then raise exception 'El músico ya tiene ocupado ese horario.'; end if;
 return new;
end;
$$;
revoke all on function mimur_private.check_booking_schedule() from public;
create trigger mimur_check_booking_schedule before insert or update of status, accepted_offer_id, event_request_id
 on public.bookings for each row execute function mimur_private.check_booking_schedule();

create function mimur_private.lock_schedule_block() returns trigger
 language plpgsql security definer set search_path = '' as $$
begin
 if not exists (select 1 from public.musicians where id = new.musician_id and user_id = auth.uid()) then
  raise exception 'Solo puedes bloquear horarios de tu propio perfil.';
 end if;
 perform 1 from public.musicians where id = new.musician_id for update;
 if exists (
  select 1 from public.bookings b join public.offers o on o.id = b.accepted_offer_id
  join public.event_requests e on e.id = b.event_request_id
  where o.musician_id = new.musician_id
  and b.status in ('pending_confirmation', 'confirmed', 'disputed')
  and e.event_date < new.ends_at
  and e.event_date + make_interval(mins => greatest(1, coalesce(e.duration_minutes, 1440))) > new.starts_at
 ) then raise exception 'Ya tienes una reserva en ese horario.'; end if;
 return new;
end;
$$;
revoke all on function mimur_private.lock_schedule_block() from public;
create trigger mimur_lock_schedule_block before insert on public.musician_schedule_blocks
 for each row execute function mimur_private.lock_schedule_block();

create function public.musician_busy_hours(p_musician_id uuid, p_from timestamptz, p_to timestamptz)
 returns table (starts_at timestamptz, ends_at timestamptz)
 language sql stable security definer set search_path = '' as $$
 select greatest(s.starts_at, p_from), least(s.ends_at, p_to)
 from (
  select b.starts_at, b.ends_at
  from public.musician_schedule_blocks b where b.musician_id = p_musician_id
  union all
  select e.event_date, e.event_date + make_interval(mins => greatest(1, coalesce(e.duration_minutes, 1440)))
  from public.bookings b join public.offers o on o.id = b.accepted_offer_id
  join public.event_requests e on e.id = b.event_request_id
  where o.musician_id = p_musician_id and b.status in ('pending_confirmation', 'confirmed', 'disputed')
 ) s
 where p_to > p_from and p_to <= p_from + interval '45 days'
 and s.starts_at < p_to and s.ends_at > p_from
 and exists (select 1 from public.musicians m where m.id = p_musician_id and m.approved);
$$;
revoke all on function public.musician_busy_hours(uuid,timestamptz,timestamptz) from public;
grant execute on function public.musician_busy_hours(uuid,timestamptz,timestamptz) to anon, authenticated;
