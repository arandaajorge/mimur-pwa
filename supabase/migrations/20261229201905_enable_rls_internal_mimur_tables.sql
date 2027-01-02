-- Defense in depth for internal MiMuR tables.
-- No direct grants are added; privileged server-side functions retain their owner bypass.
ALTER TABLE mimur_private.mp_sandbox_oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE mimur_private.mp_sandbox_sellers ENABLE ROW LEVEL SECURITY;
ALTER TABLE mimur_private.sandbox_expiration_job_state ENABLE ROW LEVEL SECURITY;
