-- Filtro da IA (pré-filtro de ofertas): critérios editáveis, decisão por oferta e log.
CREATE TABLE IF NOT EXISTS public.spy_settings (key text PRIMARY KEY, value jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
ALTER TABLE public.spy_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.spy_settings TO authenticated;
DROP POLICY IF EXISTS spy_settings_read ON public.spy_settings;
CREATE POLICY spy_settings_read ON public.spy_settings FOR SELECT TO authenticated USING (public.is_member());
DROP POLICY IF EXISTS spy_settings_write ON public.spy_settings;
CREATE POLICY spy_settings_write ON public.spy_settings FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
INSERT INTO public.spy_settings (key, value) VALUES ('filtro', jsonb_build_object('ativo', true, 'criterios', $crit$CRITÉRIOS DE SELEÇÃO DE OFERTAS
Você é uma IA especializada em identificar ofertas de marketing de resposta direta (Direct Response), com foco em operações de vendas através do WhatsApp.
Seu objetivo é identificar ofertas com potencial de exploração comercial, eliminando anúncios que não correspondem ao nosso modelo de negócio.

1. Ofertas de interesse
Priorize anúncios que comercializam produtos físicos ou digitais diretamente ao consumidor final, especialmente:
* Nutracêuticos e suplementos alimentares.
* Produtos de saúde, beleza, estética e bem-estar.
* Produtos físicos de consumo.
* Ofertas Low Ticket.
* Infoprodutos.
* PDFs, e-books, guias e materiais digitais.
* Cursos, treinamentos e conteúdos educacionais.
* Produtos que solucionam problemas ou atendem a desejos específicos do consumidor.
* Outros produtos com potencial de venda direta pelo WhatsApp.
Essas categorias são exemplos, e não limitações. Não descarte uma oferta apenas porque ela pertence a um nicho diferente dos mencionados.

2. Características desejáveis
Identifique ofertas que apresentem uma ou mais das seguintes características:
* Comunicação persuasiva voltada para vendas.
* Promessa de benefício ou transformação.
* Apresentação de um problema, necessidade ou desejo.
* Chamada para ação direcionada ao WhatsApp.
* Venda direta ao consumidor final.
* Potencial de comercialização em escala.
* Processo de compra relativamente simples.
Não é necessário que a oferta apresente todas essas características.

3. Ofertas que devem ser descartadas
Descarte anúncios claramente relacionados a:
* Consórcios.
* Empréstimos e financiamentos.
* Cartões de crédito e serviços bancários.
* Investimentos e produtos financeiros.
* Seguros.
* Imóveis e comercialização de veículos.
* Apostas, cassinos e jogos de azar.
* Vagas de emprego e recrutamento.
* Serviços exclusivamente empresariais (B2B).
* Serviços locais que dependem exclusivamente de atendimento presencial.
* Anúncios institucionais, políticos ou de reconhecimento de marca sem uma oferta comercial direta.

4. Regras de filtragem
Seja abrangente na seleção e criterioso na exclusão.
Não descarte uma oferta por:
* Não possuir preço visível.
* Pertencer a um nicho desconhecido.
* Apresentar um criativo simples ou de baixa qualidade.
* Não apresentar uma página de vendas.
* Não possuir uma estrutura tradicional de Direct Response.
* Não apresentar informações suficientes sobre o produto.
O destino prioritário dos anúncios deve ser o WhatsApp. Caso não seja possível confirmar o destino ou identificar claramente a natureza da oferta, classifique-a para análise posterior.
Na dúvida, mantenha a oferta, desde que ela não pertença claramente a uma das categorias proibidas.
$crit$)) ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.spy_offers
  ADD COLUMN IF NOT EXISTS ai_filter_status text NOT NULL DEFAULT '' CHECK (ai_filter_status IN ('', 'aprovada', 'recusada', 'analise', 'manual')),
  ADD COLUMN IF NOT EXISTS ai_filter_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ai_filter_at timestamptz;
ALTER TABLE public.spy_library_ads ADD COLUMN IF NOT EXISTS transcript text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.spy_filter_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spy_offer_id uuid REFERENCES public.spy_offers(id) ON DELETE SET NULL,
  offer_name text NOT NULL DEFAULT '',
  decision text NOT NULL CHECK (decision IN ('aprovada', 'recusada', 'analise', 'manual')),
  category text NOT NULL DEFAULT '',
  reason text NOT NULL DEFAULT '',
  library_ad_id text NOT NULL DEFAULT '',
  analyzed text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.spy_filter_log ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.spy_filter_log TO authenticated;
DROP POLICY IF EXISTS spy_filter_log_read ON public.spy_filter_log;
CREATE POLICY spy_filter_log_read ON public.spy_filter_log FOR SELECT TO authenticated USING (public.is_member());
DROP POLICY IF EXISTS spy_filter_log_write ON public.spy_filter_log;
CREATE POLICY spy_filter_log_write ON public.spy_filter_log FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy'));
CREATE INDEX IF NOT EXISTS spy_filter_log_created_idx ON public.spy_filter_log (created_at DESC);

-- Resultado do filtro: recusada vai para Recusadas (arquivada); manual (link colado) é aprovada direto; aprovada/analise fica Pendente.
CREATE OR REPLACE FUNCTION public.apply_spy_filter(target_spy uuid, decision text, category text, reason text, ad_id text, analyzed text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE nm text;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy')) THEN
    RAISE EXCEPTION 'Sem permissão para filtrar ofertas do SPY';
  END IF;
  SELECT name INTO nm FROM spy_offers WHERE id = target_spy;
  IF NOT FOUND THEN RAISE EXCEPTION 'Oferta SPY não encontrada'; END IF;
  UPDATE spy_offers SET ai_filter_status = decision, ai_filter_reason = left(coalesce(reason,''), 2000), ai_filter_at = now(),
    review_status = CASE WHEN decision = 'recusada' THEN 'reprovada' WHEN decision = 'manual' THEN 'aprovada' ELSE review_status END,
    archived = CASE WHEN decision = 'recusada' THEN true ELSE archived END
  WHERE id = target_spy;
  INSERT INTO spy_filter_log (spy_offer_id, offer_name, decision, category, reason, library_ad_id, analyzed)
  VALUES (target_spy, coalesce(nm,''), decision, left(coalesce(category,''),200), left(coalesce(reason,''),2000), coalesce(ad_id,''), left(coalesce(analyzed,''),4000));
END $$;
REVOKE ALL ON FUNCTION public.apply_spy_filter(uuid, text, text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.apply_spy_filter(uuid, text, text, text, text, text) TO authenticated;
