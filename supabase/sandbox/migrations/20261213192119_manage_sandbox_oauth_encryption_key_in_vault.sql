DO $setup$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'mimur_mp_sandbox_oauth_encryption') THEN
    IF EXISTS (SELECT 1 FROM mimur_private.mp_sandbox_sellers) THEN
      RAISE EXCEPTION 'Existen vinculaciones que requieren migracion de clave';
    END IF;
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'),
      'mimur_mp_sandbox_oauth_encryption', 'MiMuR Sandbox OAuth AES-GCM encryption key');
  END IF;
END;
$setup$;

CREATE FUNCTION public.clave_oauth_musico_sandbox()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $key$
  SELECT decrypted_secret FROM vault.decrypted_secrets
  WHERE name = 'mimur_mp_sandbox_oauth_encryption';
$key$;
REVOKE ALL ON FUNCTION public.clave_oauth_musico_sandbox() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clave_oauth_musico_sandbox() TO service_role;
