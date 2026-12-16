ALTER TABLE public.offers DROP CONSTRAINT offers_currency_check, ADD CONSTRAINT offers_currency_check CHECK (currency IN ('BRL','USD','MXN','ARS','ZAR','EUR'));
ALTER TABLE public.performance_daily DROP CONSTRAINT performance_daily_currency_check, ADD CONSTRAINT performance_daily_currency_check CHECK (currency IN ('BRL','USD','MXN','ARS','ZAR','EUR')),
  DROP CONSTRAINT performance_daily_conversion_currency_check, ADD CONSTRAINT performance_daily_conversion_currency_check CHECK (conversion_currency IN ('BRL','USD','MXN','ARS','ZAR','EUR'));
-- A campanha manda mais que o produto: o mesmo produto da LEONA pode ser vendido em ofertas de países diferentes.
DO $mig$ DECLARE f text := pg_get_functiondef('public.importar_metricas(jsonb)'::regprocedure); n text; BEGIN
  n := replace(f, '  INSERT INTO ad_links(ad_id, offer_id) SELECT DISTINCT ON (ad) ad, offer_id FROM v', '  UPDATE v SET offer_id = k.offer_id FROM ad_links k WHERE k.ad_id = v.ad AND k.has_spend;
  INSERT INTO ad_links(ad_id, offer_id) SELECT DISTINCT ON (ad) ad, offer_id FROM v');
  IF n = f THEN RAISE EXCEPTION 'função não atualizada'; END IF;
  EXECUTE n; END $mig$;
