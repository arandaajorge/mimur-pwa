-- The current MiMuR commercial policy uses a 13% commission.
-- The legacy offers constraint only allowed 0%, 10% and 15%, which rejected
-- valid v2 quotes. Align the offers range with the v2 bookings guard.
alter table public.offers
  drop constraint if exists offers_commission_bps_check;

alter table public.offers
  add constraint offers_commission_bps_check
  check (commission_bps between 0 and 3000);
