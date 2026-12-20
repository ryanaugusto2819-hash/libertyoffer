ALTER TABLE public.spy_niches
  ADD COLUMN IF NOT EXISTS instructions text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS example_ads jsonb NOT NULL DEFAULT '[]'::jsonb;
