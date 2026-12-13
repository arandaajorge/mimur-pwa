-- Urgent reservations are prepaid in a single installment.
CREATE OR REPLACE VIEW public.booking_payment_schedule
WITH (security_invoker = true) AS
SELECT b.id AS booking_id,
       b.event_request_id,
       er.event_date,
       CASE WHEN b.payment_mode = 'urgent' THEN NULL
            ELSE er.event_date - interval '72 hours'
        END AS balance_due_at,
       er.event_date - interval '48 hours' AS first_payout_at,
       b.agreed_total_mxn,
       b.musician_payout_mxn,
       b.status AS booking_status
FROM public.bookings b
JOIN public.event_requests er ON er.id = b.event_request_id;
