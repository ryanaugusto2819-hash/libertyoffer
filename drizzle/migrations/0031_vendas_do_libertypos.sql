-- 'pos' = vendas que só existem no LibertyPOS (WhatsApp fora da LEONA).
ALTER TABLE public.performance_daily DROP CONSTRAINT performance_daily_source_check, ADD CONSTRAINT performance_daily_source_check CHECK (source IN ('manual','meta','leona','pos'));
