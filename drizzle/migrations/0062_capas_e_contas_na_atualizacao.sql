-- A atualização de métricas também traz as contas de anúncio e a capa dos anúncios (link da Meta; o app baixa e guarda).
DO $mig$ DECLARE f text := pg_get_functiondef('public.importar_metricas(jsonb)'::regprocedure); n text; BEGIN
  n := replace(f, E'\n  INSERT INTO ad_links(ad_id, offer_id, name, has_spend)\n', $x$
  INSERT INTO ad_accounts(id, name, bm_id, bm_name, status) SELECT DISTINCT ON (c.id) c.id, coalesce(c.nome, c.id), coalesce(c.bm, ''), coalesce(c.bm_nome, ''), coalesce(c.status, 'ACTIVE') FROM jsonb_to_recordset(coalesce(p->'contas','[]')) c(id text, nome text, bm text, bm_nome text, status text) WHERE c.id ~ '^[0-9]+$'
    ON CONFLICT (id) DO UPDATE SET name = excluded.name, bm_id = excluded.bm_id, bm_name = excluded.bm_name, status = excluded.status, updated_at = now();
  INSERT INTO ad_links(ad_id, offer_id, name, has_spend)
$x$);
  n := replace(n, E'\n  DELETE FROM performance_daily', $x$
  UPDATE offer_ads a SET cover_source_url = c.url FROM (SELECT DISTINCT ON (k.offer_ad_id) k.offer_ad_id, x.url FROM jsonb_to_recordset(coalesce(p->'capas','[]')) x(ad text, url text) JOIN ad_links k ON k.ad_id = x.ad WHERE x.url LIKE 'https://%' AND k.offer_ad_id IS NOT NULL ORDER BY k.offer_ad_id, x.ad DESC) c WHERE a.id = c.offer_ad_id AND a.cover_file_id IS NULL;
  DELETE FROM performance_daily$x$);
  IF position('INSERT INTO ad_accounts' IN n) = 0 OR position('SET cover_source_url' IN n) = 0 THEN RAISE EXCEPTION 'função não atualizada'; END IF;
  EXECUTE n; END $mig$;
