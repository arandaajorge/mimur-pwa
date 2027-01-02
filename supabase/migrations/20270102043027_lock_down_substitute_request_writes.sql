-- Keep substitute-request writes server-controlled until the verified payment flow exists.
-- The current client only reads the directory and commission quote; it does not create requests.
-- No rows existed when this restriction was audited.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.musician_substitute_requests
  FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Musicians create own substitute requests"
  ON public.musician_substitute_requests;

COMMENT ON TABLE public.musician_substitute_requests IS
  'Substitute booking records. Writes must be performed by trusted server-side payment/booking functions; direct client writes are disabled.';
