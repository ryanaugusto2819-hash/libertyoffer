-- Número do WhatsApp do vendedor (opcional) colado junto com o link manual: a IA do funil chama direto.
ALTER TABLE spy_jobs ADD COLUMN IF NOT EXISTS whatsapp_phone text NOT NULL DEFAULT '';
