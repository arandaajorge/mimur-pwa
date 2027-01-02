CREATE OR REPLACE FUNCTION mimur_private.prevent_booking_during_schedule_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_musician_id uuid;
  v_event_start timestamptz;
  v_event_end timestamptz;
BEGIN
  SELECT o.musician_id, e.event_date,
         e.event_date + make_interval(mins => greatest(1, coalesce(e.duration_minutes, 1440)))
    INTO v_musician_id, v_event_start, v_event_end
  FROM public.offers o
  JOIN public.event_requests e ON e.id = NEW.event_request_id
  WHERE o.id = NEW.accepted_offer_id
    AND o.event_request_id = NEW.event_request_id;

  IF NOT FOUND OR v_musician_id IS NULL OR v_event_start IS NULL THEN
    RAISE EXCEPTION 'No se pudo validar el horario de la contratación.';
  END IF;

  -- Mismo mutex por músico que usa el bloqueo de agenda.
  PERFORM 1 FROM public.musicians m
  WHERE m.id = v_musician_id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.musician_schedule_blocks s
    WHERE s.musician_id = v_musician_id
      AND s.starts_at < v_event_end
      AND s.ends_at > v_event_start
  ) THEN
    RAISE EXCEPTION 'El músico bloqueó ese horario en su calendario. Selecciona otra fecha u hora.';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS bookings_reject_schedule_blocks ON public.bookings;
CREATE TRIGGER bookings_reject_schedule_blocks
BEFORE INSERT ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION mimur_private.prevent_booking_during_schedule_block();
