ALTER TABLE public.offer_ads ADD COLUMN stages text[] NOT NULL DEFAULT '{}' CHECK (stages <@ ARRAY['Validado','Testando','Pausado','Ativo'] AND NOT stages @> ARRAY['Ativo','Pausado']);
COMMENT ON COLUMN public.offer_ads.stages IS 'Status marcados à mão. Ativo/Pausado só valem quando não há informação da Meta';
UPDATE public.offer_ads SET stages = ARRAY[stage] WHERE stage <> '';
ALTER TABLE public.offer_ads DROP COLUMN stage;
