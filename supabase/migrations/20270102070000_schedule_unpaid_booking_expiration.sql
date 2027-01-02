-- Expire unpaid reservations after their existing payment deadline.
-- The function itself protects any payment with an active or unresolved attempt.
-- Keep this idempotent so applying the migration on an environment where the
-- job already exists does not create duplicate cron schedules.
do $do$
begin
  if not exists (
    select 1
    from cron.job
    where jobname = 'mimur-expire-unpaid-bookings'
  ) then
    perform cron.schedule(
      'mimur-expire-unpaid-bookings',
      '*/5 * * * *',
      $job$select public.vencer_reservas_mimur();$job$
    );
  end if;
end;
$do$;
