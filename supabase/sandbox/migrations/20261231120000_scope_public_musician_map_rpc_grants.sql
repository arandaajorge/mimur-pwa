-- MiMuR TEST: scope the public musician map RPC to explicit public API roles.
-- The map is intentionally readable without login, but PUBLIC should not inherit execution.
REVOKE ALL ON FUNCTION public.mimur_musician_map() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mimur_musician_map() TO anon, authenticated;
