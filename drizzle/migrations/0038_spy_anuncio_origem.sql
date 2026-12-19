-- Validação: achar na Biblioteca o anúncio exato que o spy viu no Instagram (o "anúncio de origem").
-- Confirma que a Biblioteca encontrada é a certa e mostra há quantos dias aquele criativo roda.
ALTER TABLE public.spy_library_ads ADD COLUMN is_origin boolean NOT NULL DEFAULT false;
ALTER TABLE public.spy_offers
  ADD COLUMN origin_status text NOT NULL DEFAULT '' CHECK (origin_status IN ('', 'confirmada', 'a_conferir', 'nao_encontrada')),
  ADD COLUMN origin_ad_id text NOT NULL DEFAULT '',
  ADD COLUMN origin_checked_at timestamptz,
  ADD COLUMN origin_notes text NOT NULL DEFAULT '';

-- Só um anúncio de origem por oferta.
CREATE UNIQUE INDEX spy_library_ads_one_origin_idx ON public.spy_library_ads (spy_offer_id) WHERE is_origin;

-- Registra o resultado da validação. 'confirmada' exige o anúncio (que precisa ser desta oferta).
CREATE FUNCTION public.set_spy_offer_origin(target_spy uuid, result text, library_ad text DEFAULT '', observation text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE dias int;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy')) THEN
    RAISE EXCEPTION 'Sem permissão para validar ofertas do SPY';
  END IF;
  IF result NOT IN ('confirmada', 'a_conferir', 'nao_encontrada') THEN
    RAISE EXCEPTION 'Status de validação inválido: %', result;
  END IF;
  IF result = 'confirmada' AND coalesce(library_ad, '') = '' THEN
    RAISE EXCEPTION 'Para confirmar, informe o anúncio de origem (library_ad)';
  END IF;
  IF coalesce(library_ad, '') <> '' AND NOT EXISTS (
       SELECT 1 FROM spy_library_ads WHERE spy_offer_id = target_spy AND library_ad_id = library_ad) THEN
    RAISE EXCEPTION 'O anúncio % não pertence a esta oferta (registre-o antes com registrar_captura_spy)', library_ad;
  END IF;

  UPDATE spy_library_ads SET is_origin = false WHERE spy_offer_id = target_spy AND is_origin;
  IF coalesce(library_ad, '') <> '' THEN
    UPDATE spy_library_ads SET is_origin = true, updated_at = now()
     WHERE spy_offer_id = target_spy AND library_ad_id = library_ad;
  END IF;

  UPDATE spy_offers SET origin_status = result, origin_ad_id = coalesce(library_ad, ''),
         origin_checked_at = now(), origin_notes = left(coalesce(observation, ''), 2000)
   WHERE id = target_spy;
  IF NOT FOUND THEN RAISE EXCEPTION 'Oferta do SPY não encontrada'; END IF;

  SELECT current_date - started_on INTO dias FROM spy_library_ads
   WHERE spy_offer_id = target_spy AND library_ad_id = library_ad;
  RETURN jsonb_build_object('spy_offer_id', target_spy, 'status', result, 'anuncio', library_ad, 'dias_rodando', dias);
END $$;
REVOKE ALL ON FUNCTION public.set_spy_offer_origin(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_spy_offer_origin(uuid, text, text, text) TO authenticated;
