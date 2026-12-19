-- Dados completos de cada anúncio da Biblioteca (puxados 1x por dia pelo script do PC).
-- Capa e vídeo ficam como links da própria Meta: aparecem e tocam no painel sem baixar.
-- Os links vencem em alguns dias, por isso a atualização diária renova.
ALTER TABLE spy_library_ads
  ADD COLUMN IF NOT EXISTS body_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS cta_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS link_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS display_format text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS platforms text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS impressions_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS impressions_index int,
  ADD COLUMN IF NOT EXISTS cover_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS video_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ended_on date,
  ADD COLUMN IF NOT EXISTS variations int,
  ADD COLUMN IF NOT EXISTS media_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

-- Grava os detalhes dos anúncios de uma oferta (os anúncios já entraram por ingest_spy_capture).
-- full_pages: páginas puxadas por inteiro hoje; anúncio delas que não veio mais fica inativo.
CREATE OR REPLACE FUNCTION public.set_spy_library_details(target_spy uuid, ads jsonb, full_pages text[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE n_upd int := 0; n_off int := 0;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy')) THEN
    RAISE EXCEPTION 'Sem permissão para registrar ofertas do SPY';
  END IF;

  UPDATE spy_library_ads l SET
    body_text         = CASE WHEN coalesce(a->>'body_text','') <> '' THEN a->>'body_text' ELSE l.body_text END,
    cta_text          = CASE WHEN coalesce(a->>'cta_text','') <> '' THEN a->>'cta_text' ELSE l.cta_text END,
    link_url          = CASE WHEN coalesce(a->>'link_url','') <> '' THEN a->>'link_url' ELSE l.link_url END,
    display_format    = CASE WHEN coalesce(a->>'display_format','') <> '' THEN a->>'display_format' ELSE l.display_format END,
    platforms         = CASE WHEN jsonb_typeof(a->'platforms') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(a->'platforms')) ELSE l.platforms END,
    impressions_text  = CASE WHEN coalesce(a->>'impressions_text','') <> '' THEN a->>'impressions_text' ELSE l.impressions_text END,
    impressions_index = coalesce(nullif(a->>'impressions_index','')::int, l.impressions_index),
    cover_url         = CASE WHEN coalesce(a->>'cover_url','') <> '' THEN a->>'cover_url' ELSE l.cover_url END,
    video_url         = CASE WHEN coalesce(a->>'video_url','') <> '' THEN a->>'video_url' ELSE l.video_url END,
    ended_on          = CASE WHEN coalesce((a->>'active')::boolean, true) THEN NULL ELSE coalesce(nullif(a->>'ended_on','')::date, l.ended_on) END,
    variations        = coalesce(nullif(a->>'variations','')::int, l.variations),
    media_checked_at  = now(),
    last_seen_at      = now(),
    updated_at        = now()
  FROM jsonb_array_elements(coalesce(ads,'[]'::jsonb)) a
  WHERE l.spy_offer_id = target_spy AND l.library_ad_id = a->>'library_ad_id';
  GET DIAGNOSTICS n_upd = ROW_COUNT;

  IF coalesce(array_length(full_pages,1),0) > 0 THEN
    UPDATE spy_library_ads l SET active = false, ended_on = coalesce(l.ended_on, current_date), updated_at = now()
    WHERE l.spy_offer_id = target_spy AND l.active AND l.page_id = ANY(full_pages)
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(ads,'[]'::jsonb)) a WHERE a->>'library_ad_id' = l.library_ad_id);
    GET DIAGNOSTICS n_off = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object('atualizados', n_upd, 'pararam', n_off);
END $$;

REVOKE ALL ON FUNCTION public.set_spy_library_details(uuid, jsonb, text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_spy_library_details(uuid, jsonb, text[]) TO authenticated;
