REVOKE EXECUTE ON FUNCTION public.musician_busy_hours(uuid,timestamptz,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.musician_busy_hours(uuid,timestamptz,timestamptz) TO authenticated;
