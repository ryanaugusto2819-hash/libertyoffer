-- Central de SPY: notificação de anúncios novos (desde a última vez que a oferta foi aberta) e status Pendente/Monitorando/Recusada.
ALTER TABLE spy_offers ADD COLUMN IF NOT EXISTS ads_seen_at timestamptz NOT NULL DEFAULT now();
-- review_spy_offer passa a aceitar voltar para 'pendente'; mark_spy_offer_seen zera a notificação.
-- (corpo aplicado direto no Supabase; ver migração aplicada "spy_status_notificacoes")
