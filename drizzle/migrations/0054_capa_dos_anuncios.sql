-- Link da capa que vem da LEONA junto com o lead do anúncio. Vence em alguns dias: o app baixa, guarda em cover_file_id e limpa.
ALTER TABLE public.offer_ads ADD COLUMN cover_source_url text NOT NULL DEFAULT '' CHECK (cover_source_url = '' OR cover_source_url LIKE 'https://%');
