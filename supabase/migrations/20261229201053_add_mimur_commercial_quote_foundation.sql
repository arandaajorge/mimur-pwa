ALTER TABLE public.musicians
  ADD COLUMN IF NOT EXISTS travel_pricing jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.musicians
  ADD CONSTRAINT musicians_travel_pricing_object
  CHECK (jsonb_typeof(travel_pricing) = 'object') NOT VALID;

ALTER TABLE public.event_requests
  ADD COLUMN IF NOT EXISTS budget_includes_all_costs boolean NOT NULL DEFAULT false;

ALTER TABLE public.offers
  ADD COLUMN IF NOT EXISTS travel_fee_mxn integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS commission_vat_mxn integer,
  ADD COLUMN IF NOT EXISTS quoted_total_mxn integer,
  ADD COLUMN IF NOT EXISTS pricing_model text NOT NULL DEFAULT 'legacy';

ALTER TABLE public.offers
  ADD CONSTRAINT offers_travel_fee_nonnegative CHECK (travel_fee_mxn >= 0) NOT VALID,
  ADD CONSTRAINT offers_commission_vat_nonnegative CHECK (commission_vat_mxn IS NULL OR commission_vat_mxn >= 0) NOT VALID,
  ADD CONSTRAINT offers_quoted_total_positive CHECK (quoted_total_mxn IS NULL OR quoted_total_mxn > 0) NOT VALID,
  ADD CONSTRAINT offers_pricing_model_valid CHECK (pricing_model IN ('legacy','v2')) NOT VALID;

CREATE TABLE IF NOT EXISTS mimur_private.commercial_policy (
  policy_key text PRIMARY KEY,
  commission_bps integer NOT NULL CHECK (commission_bps BETWEEN 0 AND 3000),
  commission_vat_bps integer NOT NULL CHECK (commission_vat_bps BETWEEN 0 AND 3000),
  mp_processing_reference_bps integer NOT NULL CHECK (mp_processing_reference_bps BETWEEN 0 AND 2000),
  mp_processing_confirmed boolean NOT NULL DEFAULT false,
  policy_status text NOT NULL DEFAULT 'draft' CHECK (policy_status IN ('draft','active','retired')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE mimur_private.commercial_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE mimur_private.commercial_policy FROM PUBLIC, anon, authenticated;

INSERT INTO mimur_private.commercial_policy
  (policy_key, commission_bps, commission_vat_bps, mp_processing_reference_bps, mp_processing_confirmed, policy_status)
VALUES
  ('default', 1300, 1600, 406, false, 'draft')
ON CONFLICT (policy_key) DO NOTHING;

CREATE OR REPLACE FUNCTION mimur_private.calculate_quote_totals(
  p_musician_fee_mxn integer,
  p_travel_fee_mxn integer,
  p_commission_bps integer DEFAULT 1300,
  p_commission_vat_bps integer DEFAULT 1600,
  p_budget_mxn integer DEFAULT NULL
)
RETURNS TABLE (
  commission_mxn integer,
  commission_vat_mxn integer,
  customer_total_mxn integer,
  within_budget boolean
)
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_commission integer;
  v_vat integer;
  v_total integer;
BEGIN
  IF p_musician_fee_mxn IS NULL OR p_musician_fee_mxn < 10
     OR p_travel_fee_mxn IS NULL OR p_travel_fee_mxn < 0
     OR p_commission_bps IS NULL OR p_commission_bps < 0 OR p_commission_bps > 3000
     OR p_commission_vat_bps IS NULL OR p_commission_vat_bps < 0 OR p_commission_vat_bps > 3000
     OR (p_budget_mxn IS NOT NULL AND p_budget_mxn < 1) THEN
    RAISE EXCEPTION 'Parámetros de cotización no válidos.';
  END IF;

  v_commission := round(p_musician_fee_mxn::numeric * p_commission_bps / 10000)::integer;
  v_vat := round(v_commission::numeric * p_commission_vat_bps / 10000)::integer;
  v_total := p_musician_fee_mxn + p_travel_fee_mxn + v_commission + v_vat;

  RETURN QUERY SELECT v_commission, v_vat, v_total,
    CASE WHEN p_budget_mxn IS NULL THEN true ELSE v_total <= p_budget_mxn END;
END;
$function$;

COMMENT ON TABLE mimur_private.commercial_policy IS
'Configuración comercial versionada de MiMuR. El registro inicial es borrador: 13% de comisión y referencia MP 4.06% NO confirmada para Checkout Pro Split 1:1.';

COMMENT ON COLUMN public.musicians.travel_pricing IS
'Tarifas de traslado configurables por el músico y por zona; estructura JSON pendiente de conectar al formulario y validación de distancias.';

COMMENT ON COLUMN public.offers.pricing_model IS
'legacy conserva la fórmula histórica. v2 identifica cotizaciones calculadas con comisión, IVA de la comisión y viáticos desglosados.';
