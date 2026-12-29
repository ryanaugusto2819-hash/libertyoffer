-- Pedidos de "Clonar fluxo": o Claude lê o fluxo espionado e monta um rascunho na LEONA.
CREATE TABLE IF NOT EXISTS public.spy_clone_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spy_offer_id uuid NOT NULL REFERENCES public.spy_offers(id) ON DELETE CASCADE,
  country text NOT NULL CHECK (country IN ('BR', 'MX')),
  product text NOT NULL DEFAULT '', brand text NOT NULL DEFAULT '', price text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando', 'montando', 'pronto', 'erro', 'cancelado')),
  flow_id text NOT NULL DEFAULT '', flow_name text NOT NULL DEFAULT '', report text NOT NULL DEFAULT '',
  created_by uuid NOT NULL DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS spy_clone_jobs_offer ON public.spy_clone_jobs (spy_offer_id, created_at DESC);
ALTER TABLE public.spy_clone_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.spy_clone_jobs FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.spy_clone_jobs TO authenticated;
DROP POLICY IF EXISTS spy_clone_jobs_spy ON public.spy_clone_jobs;
CREATE POLICY spy_clone_jobs_spy ON public.spy_clone_jobs FOR ALL TO authenticated USING (public.has_role((select auth.uid()),'admin') OR public.has_role((select auth.uid()),'spy')) WITH CHECK (public.has_role((select auth.uid()),'admin') OR public.has_role((select auth.uid()),'spy'));
