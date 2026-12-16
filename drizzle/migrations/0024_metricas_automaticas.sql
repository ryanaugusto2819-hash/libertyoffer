-- Métricas vindas da Meta (gasto e vídeo) e da LEONA (leads e vendas), por anúncio e por dia.
ALTER TABLE public.offers ADD COLUMN leona_products integer[] NOT NULL DEFAULT '{}', ADD COLUMN meta_campaigns text[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.offers.leona_products IS 'IDs dos produtos da LEONA que pertencem à oferta';
COMMENT ON COLUMN public.offers.meta_campaigns IS 'Trechos do nome das campanhas da Meta, ex.: (MX-ADT)';
ALTER TABLE public.performance_daily
  ADD COLUMN source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','meta','leona')),
  ADD COLUMN external_id text, ADD COLUMN label text,
  ADD COLUMN impressions integer CHECK (impressions >= 0), ADD COLUMN video_3s integer CHECK (video_3s >= 0),
  ADD COLUMN video_p75 integer CHECK (video_p75 >= 0), ADD COLUMN video_thruplay integer CHECK (video_thruplay >= 0);
CREATE UNIQUE INDEX performance_import_unique ON public.performance_daily(source, external_id, offer_id, date, currency) WHERE source <> 'manual';

CREATE TABLE public.ad_links(ad_id text PRIMARY KEY, offer_id uuid NOT NULL REFERENCES public.offers(id) ON DELETE CASCADE, name text NOT NULL DEFAULT '', has_spend boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.ad_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_links FROM anon, authenticated;
GRANT SELECT ON public.ad_links TO authenticated; GRANT ALL ON public.ad_links TO service_role;
CREATE POLICY ad_links_read ON public.ad_links FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'traffic'));

-- p = {de, ate, cambio:{MXN:reais por peso}, meta:[{d,ad,nome,gasto,imp,v3,p75,thru}], vendas:[{d,ad,produto,moeda,n,valor}], leads:[{d,ad,n}]}
-- Troca os dados importados do período, então repetir a mesma importação não duplica nada. Lançamentos manuais não são tocados.
CREATE FUNCTION public.importar_metricas(p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE de date := (p->>'de')::date; ate date := (p->>'ate')::date; n_meta int; n_leona int; fora jsonb;
BEGIN
  IF de IS NULL OR ate IS NULL OR de > ate THEN RAISE EXCEPTION 'Informe o período'; END IF;
  IF jsonb_typeof(p->'meta') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'vendas') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'leads') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Envie meta, vendas e leads'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements((p->'meta')||(p->'vendas')||(p->'leads')) e WHERE (e->>'d')::date NOT BETWEEN de AND ate OR e->>'d' IS NULL) THEN RAISE EXCEPTION 'Há linhas fora do período'; END IF;
  CREATE TEMP TABLE m ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(p->'meta') x(d date, ad text, nome text, gasto numeric, imp int, v3 int, p75 int, thru int);
  CREATE TEMP TABLE v ON COMMIT DROP AS SELECT x.*, (SELECT o.id FROM offers o WHERE x.produto = ANY(o.leona_products) ORDER BY o.created_at LIMIT 1) offer_id FROM jsonb_to_recordset(p->'vendas') x(d date, ad text, produto int, moeda text, n int, valor numeric);
  CREATE TEMP TABLE l ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(p->'leads') x(d date, ad text, n int);
  IF EXISTS (SELECT 1 FROM v WHERE moeda <> 'BRL' AND (p->'cambio'->>moeda) IS NULL) THEN RAISE EXCEPTION 'Falta o câmbio de uma moeda'; END IF;

  INSERT INTO ad_links(ad_id, offer_id, name, has_spend)
    SELECT DISTINCT ON (m.ad) m.ad, o.id, m.nome, true FROM m JOIN offers o ON EXISTS (SELECT 1 FROM unnest(o.meta_campaigns) t WHERE t <> '' AND position(lower(t) IN lower(m.nome)) > 0) ORDER BY m.ad, o.created_at
    ON CONFLICT (ad_id) DO UPDATE SET offer_id = excluded.offer_id, name = excluded.name, has_spend = true, updated_at = now();
  INSERT INTO ad_links(ad_id, offer_id) SELECT DISTINCT ON (ad) ad, offer_id FROM v WHERE offer_id IS NOT NULL AND ad ~ '^[0-9]+$' ORDER BY ad, d DESC ON CONFLICT (ad_id) DO NOTHING;

  DELETE FROM performance_daily WHERE source IN ('meta','leona') AND date BETWEEN de AND ate;
  INSERT INTO performance_daily(offer_id, date, currency, ad_spend, impressions, video_3s, video_p75, video_thruplay, conversion_currency, conversion_rate, source, external_id, label, created_by)
    SELECT o.id, m.d, 'BRL', m.gasto, m.imp, m.v3, m.p75, m.thru,
      CASE WHEN o.currency <> 'BRL' AND p->'cambio' ? o.currency THEN o.currency END, CASE WHEN o.currency <> 'BRL' AND p->'cambio' ? o.currency THEN 1/(p->'cambio'->>o.currency)::numeric END,
      'meta', m.ad, m.nome, o.created_by FROM m JOIN ad_links k ON k.ad_id = m.ad JOIN offers o ON o.id = k.offer_id WHERE k.has_spend AND (m.gasto > 0 OR m.imp > 0);
  GET DIAGNOSTICS n_meta = ROW_COUNT;
  INSERT INTO performance_daily(offer_id, date, currency, revenue, orders, leads, conversion_currency, conversion_rate, source, external_id, label, created_by)
    SELECT o.id, t.d, t.moeda, sum(t.valor), sum(t.vendas), sum(t.leads), CASE WHEN t.moeda <> 'BRL' THEN 'BRL' END, CASE WHEN t.moeda <> 'BRL' THEN (p->'cambio'->>t.moeda)::numeric END, 'leona', t.ad, max(k.name), o.created_by
    FROM (SELECT offer_id, d, coalesce(ad,'sem-anuncio') ad, moeda, valor, n vendas, 0 leads FROM v WHERE offer_id IS NOT NULL
      UNION ALL SELECT k.offer_id, l.d, l.ad, CASE WHEN o.currency = 'BRL' OR p->'cambio' ? o.currency THEN o.currency ELSE 'BRL' END, 0, 0, l.n FROM l JOIN ad_links k ON k.ad_id = l.ad JOIN offers o ON o.id = k.offer_id) t
    JOIN offers o ON o.id = t.offer_id LEFT JOIN ad_links k ON k.ad_id = t.ad GROUP BY o.id, t.d, t.moeda, t.ad, o.created_by;
  GET DIAGNOSTICS n_leona = ROW_COUNT;
  SELECT jsonb_build_object(
    'campanhas_sem_oferta', (SELECT coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'gasto', g)), '[]') FROM (SELECT nome, sum(gasto) g FROM m WHERE NOT EXISTS (SELECT 1 FROM ad_links k WHERE k.ad_id = m.ad) GROUP BY nome HAVING sum(gasto) > 0) s),
    'produtos_sem_oferta', (SELECT coalesce(jsonb_agg(jsonb_build_object('produto', produto, 'vendas', q)), '[]') FROM (SELECT produto, sum(n) q FROM v WHERE offer_id IS NULL GROUP BY produto) s),
    'leads_sem_oferta', (SELECT coalesce(sum(n), 0) FROM l WHERE NOT EXISTS (SELECT 1 FROM ad_links k WHERE k.ad_id = l.ad)),
    'vendas_sem_gasto', (SELECT coalesce(sum(n), 0) FROM v WHERE offer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ad_links k WHERE k.ad_id = v.ad AND k.has_spend))) INTO fora;
  DROP TABLE m, v, l;
  RETURN jsonb_build_object('linhas_meta', n_meta, 'linhas_leona', n_leona) || fora;
END $$;
REVOKE ALL ON FUNCTION public.importar_metricas(jsonb) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.importar_metricas(jsonb) TO service_role;
