-- Conta de anúncio (CA) e Business Manager (BM) de cada anúncio da Meta.
CREATE TABLE public.ad_accounts(id text PRIMARY KEY, name text NOT NULL DEFAULT '', bm_id text NOT NULL DEFAULT '', bm_name text NOT NULL DEFAULT '', status text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.ad_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_accounts FROM anon, authenticated;
GRANT SELECT ON public.ad_accounts TO authenticated; GRANT ALL ON public.ad_accounts TO service_role;
CREATE POLICY ad_accounts_read ON public.ad_accounts FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'traffic'));
ALTER TABLE public.ad_links ADD COLUMN account_id text REFERENCES public.ad_accounts(id) ON DELETE SET NULL;
DO $mig$ DECLARE f text := pg_get_functiondef('public.importar_metricas(jsonb)'::regprocedure); n text; BEGIN
  n := replace(f, 'anuncio text, status text);', 'anuncio text, status text, conta text);');
  n := replace(n, 'status = coalesce(x.status, k.status)', 'status = coalesce(x.status, k.status), account_id = coalesce((SELECT c.id FROM ad_accounts c WHERE c.id = x.conta), k.account_id)');
  n := replace(n, 'DISTINCT ON (ad) ad, anuncio, status FROM m', 'DISTINCT ON (ad) ad, anuncio, status, conta FROM m');
  IF position('conta text' IN n) = 0 OR position('x.conta' IN n) = 0 OR position('status, conta FROM m' IN n) = 0 THEN RAISE EXCEPTION 'função não atualizada'; END IF;
  EXECUTE n; END $mig$;
