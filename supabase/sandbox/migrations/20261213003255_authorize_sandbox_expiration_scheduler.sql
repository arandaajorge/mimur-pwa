CREATE FUNCTION public.autorizar_conciliacion_sandbox(p_digest text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $auth$
  SELECT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'mimur_sandbox_expiration_worker'
      AND encode(extensions.digest(decrypted_secret, 'sha256'), 'hex') = p_digest
  );
$auth$;
REVOKE ALL ON FUNCTION public.autorizar_conciliacion_sandbox(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.autorizar_conciliacion_sandbox(text) TO service_role;
