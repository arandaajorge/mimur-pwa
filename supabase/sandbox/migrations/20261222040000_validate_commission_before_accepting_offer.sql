DO $migration$
DECLARE
  v_definition text;
  v_old text := $old$IF p_decision = 'accepted' AND v_aprobado IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Tu perfil de músico no está aprobado.';
  END IF;$old$;
  v_new text := $new$IF p_decision = 'accepted' AND v_aprobado IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Tu perfil de músico no está aprobado.';
  END IF;

  IF p_decision = 'accepted' AND NOT EXISTS (
    SELECT 1 FROM public.offers o
    WHERE o.id = p_offer_id AND o.commission_bps IN (1000, 1500)
  ) THEN
    RAISE EXCEPTION 'La comisión MiMuR de esta oferta no es válida. Actualiza la solicitud.';
  END IF;$new$;
BEGIN
  SELECT pg_get_functiondef('public.responder_oferta_musico(uuid,text,integer)'::regprocedure)
  INTO v_definition;
  IF position(v_old in v_definition) = 0 THEN
    RAISE EXCEPTION 'No se encontró el control de aprobación esperado; no se aplicaron cambios.';
  END IF;
  EXECUTE replace(v_definition, v_old, v_new);
END;
$migration$;
