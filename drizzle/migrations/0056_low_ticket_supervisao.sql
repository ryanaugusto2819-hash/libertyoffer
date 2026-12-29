-- Low Ticket: supervisão (detalhe de cada produto e posição na busca), ritmo de 2 palavras a cada 3 h e dias mínimos no Brasil.
ALTER TABLE public.lt_search_log ADD COLUMN IF NOT EXISTS audited boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '[]'::jsonb;
UPDATE public.spy_settings SET value = value || '{"max_anuncios": 400, "br_dias": 7, "palavras_por_rodada": 2, "intervalo_horas": 3, "conferir_palavras": 4}'::jsonb, updated_at = now() WHERE key = 'low_ticket';
