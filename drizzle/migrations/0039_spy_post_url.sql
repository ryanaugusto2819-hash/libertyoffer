-- Link do post/anúncio no Instagram (copiado pelo celular ou mandado à mão).
-- A IA abre esse link para pegar a capa do vídeo e achar o anúncio de origem na Biblioteca.
ALTER TABLE spy_offers ADD COLUMN IF NOT EXISTS post_url text NOT NULL DEFAULT '';
