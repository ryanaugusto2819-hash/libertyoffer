-- Links temporários (7 dias) dos arquivos do fluxo, para o Claude ouvir e ver as mídias ao clonar.
ALTER TABLE public.spy_clone_jobs ADD COLUMN IF NOT EXISTS files jsonb NOT NULL DEFAULT '[]'::jsonb;
