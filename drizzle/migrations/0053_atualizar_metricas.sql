-- Botão "Atualizar" dos resultados: cada clique vira um pedido, que o Claude atende com os MCPs da Meta e da LEONA.
CREATE TABLE public.metric_refreshes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando','processando','concluida','erro')),
  de date NOT NULL,
  ate date NOT NULL,
  cambio jsonb NOT NULL DEFAULT '{}',
  resumo jsonb,
  error text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK (de <= ate)
);
-- Um pedido de cada vez: dois cliques não disparam duas importações.
CREATE UNIQUE INDEX metric_refreshes_open_idx ON public.metric_refreshes ((true)) WHERE status IN ('aguardando','processando');
CREATE INDEX metric_refreshes_recent_idx ON public.metric_refreshes (created_at DESC);
ALTER TABLE public.metric_refreshes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.metric_refreshes FROM anon, authenticated;
GRANT SELECT ON public.metric_refreshes TO authenticated;
GRANT ALL ON public.metric_refreshes TO service_role;
CREATE POLICY metric_refreshes_read ON public.metric_refreshes FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'traffic'));

-- Importa e fecha o pedido na mesma transação: ou entra tudo, ou nada muda.
CREATE FUNCTION public.concluir_atualizacao(target uuid, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE r public.metric_refreshes; res jsonb;
BEGIN
  SELECT * INTO r FROM metric_refreshes WHERE id = target FOR UPDATE;
  IF r.id IS NULL OR r.status NOT IN ('aguardando','processando') THEN RAISE EXCEPTION 'Pedido não está aberto'; END IF;
  IF (p->>'de')::date IS DISTINCT FROM r.de OR (p->>'ate')::date IS DISTINCT FROM r.ate THEN RAISE EXCEPTION 'O período não é o do pedido'; END IF;
  IF jsonb_typeof(p->'meta') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'meta') = 0 THEN RAISE EXCEPTION 'Sem dados da Meta: nada foi alterado'; END IF;
  res := importar_metricas(p);
  UPDATE metric_refreshes SET status = 'concluida', resumo = res, error = '', finished_at = now() WHERE id = target;
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.concluir_atualizacao(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.concluir_atualizacao(uuid, jsonb) TO service_role;
