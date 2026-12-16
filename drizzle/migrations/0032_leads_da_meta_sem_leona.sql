-- meta[].leads: conversas contadas pela Meta, só para anúncios cujo WhatsApp está fora da LEONA.
DO $mig$ DECLARE f text := pg_get_functiondef('public.importar_metricas(jsonb)'::regprocedure); n text; BEGIN
  n := replace(f, 'status text, conta text);', 'status text, conta text, leads int);');
  n := replace(n, 'currency, ad_spend, impressions', 'currency, ad_spend, leads, impressions');
  n := replace(n, '''BRL'', m.gasto, m.imp', '''BRL'', m.gasto, coalesce(m.leads, 0), m.imp');
  n := replace(n, '(m.gasto > 0 OR m.imp > 0)', '(m.gasto > 0 OR m.imp > 0 OR m.leads > 0)');
  IF position('conta text, leads int' IN n) = 0 OR position('ad_spend, leads, impressions' IN n) = 0 OR position('coalesce(m.leads, 0), m.imp' IN n) = 0 OR position('OR m.leads > 0' IN n) = 0 THEN RAISE EXCEPTION 'função não atualizada'; END IF;
  EXECUTE n; END $mig$;
