-- Evaluate auth.uid() once per statement instead of once per candidate row.
-- Policy predicates and authorization semantics remain unchanged.
drop policy if exists "Users read relevant bookings" on public.bookings;
create policy "Users read relevant bookings" on public.bookings
for select to authenticated
using (
  exists (
    select 1 from public.event_requests er
    where er.id = bookings.event_request_id
      and er.customer_id = (select auth.uid())
  )
  or exists (
    select 1 from public.offers o
    join public.musicians m on m.id = o.musician_id
    where o.id = bookings.accepted_offer_id
      and m.user_id = (select auth.uid())
  )
);

drop policy if exists "Customers cancel own open requests" on public.event_requests;
create policy "Customers cancel own open requests" on public.event_requests
for update to authenticated
using (customer_id = (select auth.uid()) and status = 'open'::public.request_status)
with check (customer_id = (select auth.uid()) and status = 'cancelled'::public.request_status);

drop policy if exists "Customers read own requests" on public.event_requests;
create policy "Customers read own requests" on public.event_requests
for select to authenticated
using (customer_id = (select auth.uid()));

drop policy if exists "Users read their authorized requests" on public.event_requests;
create policy "Users read their authorized requests" on public.event_requests
for select to authenticated
using (customer_id = (select auth.uid()) or mimur_private.musician_has_request(id));

drop policy if exists "Users read own favorites" on public.favorites;
create policy "Users read own favorites" on public.favorites
for select to authenticated
using (customer_id = (select auth.uid()));

drop policy if exists "Users remove own favorites" on public.favorites;
create policy "Users remove own favorites" on public.favorites
for delete to authenticated
using (customer_id = (select auth.uid()));

drop policy if exists "Musicians insert own row" on public.musicians;
create policy "Musicians insert own row" on public.musicians
for insert to authenticated
with check (user_id = (select auth.uid()) and approved = false);

drop policy if exists "Musicians read own row" on public.musicians;
create policy "Musicians read own row" on public.musicians
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Musicians update own row" on public.musicians;
create policy "Musicians update own row" on public.musicians
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile" on public.profiles
for insert to authenticated
with check ((select auth.uid()) = id and role = 'customer'::public.app_role);

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile" on public.profiles
for select to authenticated
using ((select auth.uid()) = id);

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles
for update to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);
