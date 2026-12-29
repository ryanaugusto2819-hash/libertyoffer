-- Etiquetas da oferta do Spy trocadas à mão. Chave ausente = automático; 'nenhuma' = escondida.
-- Ex.: {"scale":"escalada","source":"manual","validated":"sim","operation":"nenhuma"}
ALTER TABLE public.spy_offers ADD COLUMN IF NOT EXISTS manual_tags jsonb NOT NULL DEFAULT '{}'::jsonb;
