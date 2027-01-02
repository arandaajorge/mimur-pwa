CREATE INDEX IF NOT EXISTS idx_event_requests_customer_id
  ON public.event_requests (customer_id);

CREATE INDEX IF NOT EXISTS idx_favorites_musician_id
  ON public.favorites (musician_id);

CREATE INDEX IF NOT EXISTS idx_mimur_redistribution_queue_event_request_id
  ON public.mimur_redistribution_queue (event_request_id);

CREATE INDEX IF NOT EXISTS idx_offers_musician_id
  ON public.offers (musician_id);
