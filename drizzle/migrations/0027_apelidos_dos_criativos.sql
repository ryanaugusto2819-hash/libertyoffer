ALTER TABLE public.offer_ads ADD COLUMN aliases text[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.offer_ads.aliases IS 'Nomes antigos do mesmo criativo (ex.: AD36 para ADT36)';
-- AD36, AD-36, ad 036 => AD36; DY-1 e DY01 => DY1
CREATE FUNCTION public.creative_key(t text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT regexp_replace(regexp_replace(upper(coalesce(t,'')), '[^A-Z0-9]', '', 'g'), '([A-Z])0+([0-9])', '\1\2', 'g') $$;
REVOKE ALL ON FUNCTION public.creative_key(text) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.creative_key(text) TO authenticated, service_role;
CREATE FUNCTION public.keep_creative_alias() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN IF public.creative_key(new.name) <> public.creative_key(old.name) AND NOT old.name = ANY(new.aliases) THEN new.aliases := new.aliases || old.name; END IF; RETURN new; END $$;
REVOKE ALL ON FUNCTION public.keep_creative_alias() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER offer_ads_alias BEFORE UPDATE OF name ON public.offer_ads FOR EACH ROW EXECUTE FUNCTION public.keep_creative_alias();
DO $mig$ DECLARE f text := pg_get_functiondef('public.importar_metricas(jsonb)'::regprocedure); n text; BEGIN
  n := replace(f, 'DISTINCT ON (k.offer_id, lower(trim(m.anuncio)))', 'DISTINCT ON (k.offer_id, creative_key(m.anuncio))');
  n := replace(n, 'AND k.offer_ad_id IS NULL ON CONFLICT DO NOTHING', 'AND k.offer_ad_id IS NULL AND NOT EXISTS (SELECT 1 FROM offer_ads a, unnest(a.aliases || a.name) z WHERE a.offer_id = k.offer_id AND creative_key(z) = creative_key(m.anuncio)) ON CONFLICT DO NOTHING');
  n := replace(n, 'AND lower(a.name) = lower(trim(x.anuncio))', 'AND EXISTS (SELECT 1 FROM unnest(a.aliases || a.name) z WHERE creative_key(z) = creative_key(x.anuncio)) ORDER BY a.created_at LIMIT 1');
  IF position('creative_key(m.anuncio))' IN n) = 0 OR position('NOT EXISTS (SELECT 1 FROM offer_ads a, unnest' IN n) = 0 OR position('creative_key(x.anuncio)' IN n) = 0 THEN RAISE EXCEPTION 'função não atualizada'; END IF;
  EXECUTE n; END $mig$;
