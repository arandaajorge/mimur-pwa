DO $migration$
DECLARE
  v_definition text;
  v_old text := 'IF (v_oferta.commission_bps IS NULL OR v_oferta.commission_bps NOT IN (0, 1000, 1500))';
  v_new text := 'IF (v_oferta.commission_bps IS NULL OR v_oferta.commission_bps NOT IN (1000, 1500))';
BEGIN
  SELECT pg_get_functiondef('public.confirmar_contratacion_cliente(uuid)'::regprocedure)
  INTO v_definition;

  IF position(v_old in v_definition) = 0 THEN
    RAISE EXCEPTION 'No se encontró la validación de comisión esperada; no se aplicaron cambios.';
  END IF;

  EXECUTE replace(v_definition, v_old, v_new);
END;
$migration$;
