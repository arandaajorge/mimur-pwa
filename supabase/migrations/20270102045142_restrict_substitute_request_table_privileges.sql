REVOKE ALL PRIVILEGES ON TABLE public.musician_substitute_requests
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.musician_substitute_requests
  TO authenticated;

COMMENT ON TABLE public.musician_substitute_requests IS
  'Substitute booking records. Authenticated users may only read rows where they participate; all writes and administrative table operations must be performed by trusted server-side payment/booking functions.';
