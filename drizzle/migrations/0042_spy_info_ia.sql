-- Informações da oferta SPY que a IA vai preencher (botão "Gerar informações da oferta").
ALTER TABLE spy_offers
  ADD COLUMN IF NOT EXISTS product_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS unique_mechanism text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS problem_mechanism text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ai_description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ai_info_at timestamptz;
