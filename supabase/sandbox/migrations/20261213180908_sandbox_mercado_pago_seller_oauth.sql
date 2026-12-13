CREATE TABLE mimur_private.mp_sandbox_oauth_states (
  state_hash text PRIMARY KEY CHECK (state_hash ~ '^[a-f0-9]{64}$'),
  musician_id uuid NOT NULL UNIQUE REFERENCES public.musicians(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE mimur_private.mp_sandbox_sellers (
  musician_id uuid PRIMARY KEY REFERENCES public.musicians(id) ON DELETE CASCADE,
  merchant_id text NOT NULL CHECK (merchant_id ~ '^[1-9][0-9]{0,19}$'),
  encrypted_tokens text NOT NULL,
  token_expires_at timestamptz NOT NULL
);
REVOKE ALL ON mimur_private.mp_sandbox_oauth_states, mimur_private.mp_sandbox_sellers FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.iniciar_oauth_musico_sandbox(p_owner uuid, p_state text, p_verifier text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE p_musician uuid;
BEGIN
  SELECT m.id INTO p_musician FROM public.musicians m WHERE m.user_id = p_owner AND m.approved;
  IF p_musician IS NULL THEN RETURN false; END IF;
  DELETE FROM mimur_private.mp_sandbox_oauth_states WHERE expires_at <= statement_timestamp();
  INSERT INTO mimur_private.mp_sandbox_oauth_states (state_hash, musician_id, owner_id, verifier, expires_at)
  VALUES (p_state, p_musician, p_owner, p_verifier, statement_timestamp() + interval '10 minutes')
  ON CONFLICT (musician_id) DO UPDATE
  SET state_hash=EXCLUDED.state_hash, owner_id=EXCLUDED.owner_id, verifier=EXCLUDED.verifier, expires_at=EXCLUDED.expires_at;
  RETURN true;
END;
$fn$;
CREATE FUNCTION public.consumir_oauth_musico_sandbox(p_state text)
RETURNS TABLE(musician_id uuid, owner_id uuid, verifier text)
LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $fn$
  DELETE FROM mimur_private.mp_sandbox_oauth_states s
  WHERE s.state_hash=p_state AND s.expires_at>statement_timestamp()
    AND EXISTS (SELECT 1 FROM public.musicians m WHERE m.id=s.musician_id AND m.user_id=s.owner_id AND m.approved)
  RETURNING s.musician_id,s.owner_id,s.verifier;
$fn$;
CREATE FUNCTION public.guardar_oauth_musico_sandbox(
 p_musician uuid,p_owner uuid,p_merchant text,p_tokens text,p_expires timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
BEGIN
  PERFORM 1 FROM public.musicians WHERE id=p_musician AND user_id=p_owner AND approved FOR UPDATE;
  IF NOT FOUND OR p_expires<=statement_timestamp() THEN RETURN false; END IF;
  INSERT INTO mimur_private.mp_sandbox_sellers (musician_id,merchant_id,encrypted_tokens,token_expires_at)
  VALUES (p_musician,p_merchant,p_tokens,p_expires)
  ON CONFLICT (musician_id) DO UPDATE SET encrypted_tokens=EXCLUDED.encrypted_tokens,token_expires_at=EXCLUDED.token_expires_at
  WHERE mp_sandbox_sellers.merchant_id=EXCLUDED.merchant_id;
  RETURN FOUND;
END;
$fn$;
REVOKE ALL ON FUNCTION public.iniciar_oauth_musico_sandbox(uuid,text,text), public.consumir_oauth_musico_sandbox(text),
 public.guardar_oauth_musico_sandbox(uuid,uuid,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.iniciar_oauth_musico_sandbox(uuid,text,text), public.consumir_oauth_musico_sandbox(text),
 public.guardar_oauth_musico_sandbox(uuid,uuid,text,text,timestamptz) TO service_role;
