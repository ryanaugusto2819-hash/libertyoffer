-- Pipeline do SPY automático (Instagram nativo + Biblioteca de Anúncios + funil do WhatsApp).
-- Ofertas novas do agente entram como 'pendente' e só aparecem no painel depois da aprovação.
-- Ofertas já existentes (criadas à mão) ficam 'aprovada'.

ALTER TABLE public.spy_offers
  ADD COLUMN source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','nativo','biblioteca')),
  ADD COLUMN review_status text NOT NULL DEFAULT 'aprovada' CHECK (review_status IN ('pendente','aprovada','reprovada')),
  ADD COLUMN reviewed_by uuid REFERENCES public.profiles(id),
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN page_name text NOT NULL DEFAULT '',
  ADD COLUMN page_id text NOT NULL DEFAULT '',
  ADD COLUMN ad_text text NOT NULL DEFAULT '',
  ADD COLUMN whatsapp_phone text NOT NULL DEFAULT '',
  ADD COLUMN whatsapp_prefill text NOT NULL DEFAULT '',
  ADD COLUMN search_term text NOT NULL DEFAULT '',
  ADD COLUMN ai_tags jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN relevance_score smallint CHECK (relevance_score BETWEEN 0 AND 100),
  ADD COLUMN first_seen_at timestamptz NOT NULL DEFAULT now();

-- Busca rápida para não espionar a mesma oferta duas vezes (inclui reprovadas).
CREATE INDEX spy_offers_phone_idx ON public.spy_offers (whatsapp_phone) WHERE whatsapp_phone <> '';
CREATE INDEX spy_offers_page_idx ON public.spy_offers (lower(page_name)) WHERE page_name <> '';
CREATE INDEX spy_offers_review_idx ON public.spy_offers (review_status, first_seen_at);

-- Fluxo do WhatsApp capturado, mensagem por mensagem (formato padrão lido pelo agente da LEONA).
CREATE TABLE public.spy_flow_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spy_offer_id uuid NOT NULL REFERENCES public.spy_offers(id) ON DELETE CASCADE,
  position int NOT NULL CHECK (position > 0),
  sender text NOT NULL CHECK (sender IN ('anunciante','cliente')),
  kind text NOT NULL CHECK (kind IN ('texto','audio','imagem','video','documento','link','contato','localizacao')),
  content text NOT NULL DEFAULT '',
  transcript text NOT NULL DEFAULT '',
  file_id uuid REFERENCES public.files(id) ON DELETE SET NULL,
  delay_seconds int NOT NULL DEFAULT 0 CHECK (delay_seconds >= 0),
  trigger text NOT NULL DEFAULT 'sequencia' CHECK (trigger IN ('sequencia','resposta_cliente')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (spy_offer_id, position)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.spy_flow_steps TO authenticated;
GRANT ALL ON public.spy_flow_steps TO service_role;
ALTER TABLE public.spy_flow_steps ENABLE ROW LEVEL SECURITY;
CREATE POLICY spy_flow_steps_read ON public.spy_flow_steps FOR SELECT TO authenticated USING (public.is_member());
CREATE POLICY spy_flow_steps_write ON public.spy_flow_steps FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy'))
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy'));

-- Aprovar ou reprovar uma oferta espionada. Reprovada é arquivada (some do painel, mas segue no banco para o dedupe).
CREATE FUNCTION public.review_spy_offer(target_spy uuid, decision text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Apenas administradores aprovam ofertas do SPY';
  END IF;
  IF decision NOT IN ('aprovada','reprovada') THEN
    RAISE EXCEPTION 'Decisão inválida: %', decision;
  END IF;
  UPDATE public.spy_offers
     SET review_status = decision,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         archived = (decision = 'reprovada')
   WHERE id = target_spy;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Oferta do SPY não encontrada';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.review_spy_offer(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_spy_offer(uuid, text) TO authenticated;
