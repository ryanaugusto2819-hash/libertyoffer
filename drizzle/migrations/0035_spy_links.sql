-- Fila de links do SPY: você cola o link de um anúncio achado na mão e o trabalhador do PC faz o resto.
CREATE TABLE public.spy_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  url text NOT NULL CHECK (url ~ '^https?://' AND length(url) <= 2000),
  kind text NOT NULL CHECK (kind IN ('instagram','biblioteca','whatsapp','outro')),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  status text NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando','processando','concluida','erro')),
  attempts int NOT NULL DEFAULT 0,
  spy_offer_id uuid REFERENCES public.spy_offers(id) ON DELETE SET NULL,
  error text NOT NULL DEFAULT '',
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
CREATE INDEX spy_jobs_queue_idx ON public.spy_jobs (status, created_at);
-- O mesmo link não entra duas vezes enquanto estiver na fila.
CREATE UNIQUE INDEX spy_jobs_open_url_idx ON public.spy_jobs (url) WHERE status IN ('aguardando','processando');

GRANT SELECT, INSERT, UPDATE, DELETE ON public.spy_jobs TO authenticated;
GRANT ALL ON public.spy_jobs TO service_role;
ALTER TABLE public.spy_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY spy_jobs_read ON public.spy_jobs FOR SELECT TO authenticated USING (public.is_member());
CREATE POLICY spy_jobs_insert ON public.spy_jobs FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() AND status = 'aguardando' AND (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy')));
CREATE POLICY spy_jobs_update ON public.spy_jobs FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy'))
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy'));
CREATE POLICY spy_jobs_delete ON public.spy_jobs FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));

-- O trabalhador pega o próximo link. Tarefas presas em "processando" há mais de 30 min voltam para a fila (até 3 tentativas).
CREATE FUNCTION public.claim_spy_job() RETURNS SETOF public.spy_jobs
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy')) THEN
    RAISE EXCEPTION 'Sem permissão para processar links do SPY';
  END IF;
  UPDATE spy_jobs SET status = CASE WHEN attempts >= 3 THEN 'erro' ELSE 'aguardando' END,
                      error = CASE WHEN attempts >= 3 THEN 'Travou 3 vezes no processamento' ELSE error END
   WHERE status = 'processando' AND claimed_at < now() - interval '30 minutes';
  RETURN QUERY
  UPDATE spy_jobs j SET status = 'processando', claimed_at = now(), attempts = j.attempts + 1
   WHERE j.id = (SELECT id FROM spy_jobs WHERE status = 'aguardando' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
  RETURNING j.*;
END $$;

-- O trabalhador informa o resultado.
CREATE FUNCTION public.finish_spy_job(target uuid, ok boolean, result_offer uuid DEFAULT NULL, message text DEFAULT '') RETURNS public.spy_jobs
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE r public.spy_jobs;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy')) THEN
    RAISE EXCEPTION 'Sem permissão para processar links do SPY';
  END IF;
  UPDATE spy_jobs SET status = CASE WHEN ok THEN 'concluida' ELSE 'erro' END,
                      spy_offer_id = coalesce(result_offer, spy_offer_id),
                      error = CASE WHEN ok THEN '' ELSE left(coalesce(message,''), 2000) END,
                      finished_at = now()
   WHERE id = target AND status = 'processando'
  RETURNING * INTO r;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Link não está em processamento'; END IF;
  RETURN r;
END $$;

REVOKE ALL ON FUNCTION public.claim_spy_job() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finish_spy_job(uuid, boolean, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_spy_job() TO authenticated;
GRANT EXECUTE ON FUNCTION public.finish_spy_job(uuid, boolean, uuid, text) TO authenticated;
