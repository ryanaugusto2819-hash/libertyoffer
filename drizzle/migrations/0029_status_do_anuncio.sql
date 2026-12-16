ALTER TABLE public.offer_ads ADD COLUMN stage text NOT NULL DEFAULT '' CHECK (stage IN ('','Validado','Testando','Pausado','Ativo'));
COMMENT ON COLUMN public.offer_ads.stage IS 'Status escolhido à mão; vazio = segue a Meta (Ativo ou Pausado)';
