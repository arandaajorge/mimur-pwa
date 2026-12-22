-- Remove exact duplicate partial unique indexes; retain the copies already used by the planner.
drop index if exists public.booking_payments_unique_installment;
drop index if exists public.idx_booking_payments_provider_payment;
