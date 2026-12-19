-- Biblioteca de Anúncios das ofertas espionadas: várias páginas por oferta, anúncios da Biblioteca e histórico diário.
-- Tudo entra por public.ingest_spy_capture(jsonb), que junta capturas da mesma operação em vez de duplicar.

-- Páginas do Facebook que rodam a oferta (uma operação costuma usar várias).
CREATE TABLE public.spy_offer_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spy_offer_id uuid NOT NULL REFERENCES public.spy_offers(id) ON DELETE CASCADE,
  page_id text NOT NULL CHECK (page_id ~ '^[0-9]+$'),
  page_name text NOT NULL DEFAULT '',
  library_url text NOT NULL DEFAULT '',
  active_ads int CHECK (active_ads >= 0),
  currency text NOT NULL DEFAULT '',
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (spy_offer_id, page_id)
);
CREATE INDEX spy_offer_pages_page_idx ON public.spy_offer_pages (page_id);

-- Anúncios da Biblioteca ligados à oferta (o ID da Biblioteca é único).
CREATE TABLE public.spy_library_ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spy_offer_id uuid NOT NULL REFERENCES public.spy_offers(id) ON DELETE CASCADE,
  page_id text NOT NULL DEFAULT '',
  library_ad_id text NOT NULL UNIQUE CHECK (library_ad_id ~ '^[0-9]+$'),
  title text NOT NULL DEFAULT '',
  snapshot_url text NOT NULL DEFAULT '',
  started_on date,
  active boolean NOT NULL DEFAULT true,
  reach bigint CHECK (reach >= 0),
  demographics jsonb NOT NULL DEFAULT '{}'::jsonb,
  file_id uuid REFERENCES public.files(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX spy_library_ads_offer_idx ON public.spy_library_ads (spy_offer_id, active);

-- Foto do dia: mostra se a oferta está escalando (mais anúncios/páginas) ou morrendo.
CREATE TABLE public.spy_offer_daily (
  spy_offer_id uuid NOT NULL REFERENCES public.spy_offers(id) ON DELETE CASCADE,
  day date NOT NULL DEFAULT current_date,
  active_ads int NOT NULL DEFAULT 0,
  pages int NOT NULL DEFAULT 0,
  reach bigint,
  PRIMARY KEY (spy_offer_id, day)
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['spy_offer_pages','spy_library_ads','spy_offer_daily'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_member())', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.has_role(auth.uid(),''admin'') OR public.has_role(auth.uid(),''spy'')) WITH CHECK (public.has_role(auth.uid(),''admin'') OR public.has_role(auth.uid(),''spy''))', t || '_write', t);
  END LOOP;
END $$;

-- Número de WhatsApp só com dígitos e "+" (ex.: +5511999998888), para comparar sem erro.
-- Sem "+" e com até 11 dígitos, é número nacional: recebe o DDI padrão (55 = Brasil; 52 = México).
CREATE FUNCTION public.normalize_phone(p text, default_ddi text DEFAULT '55') RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN d = '' THEN ''
    WHEN btrim(coalesce(p,'')) LIKE '+%' THEN '+' || d
    WHEN d LIKE '00%' THEN '+' || substr(d, 3)
    WHEN length(d) <= 11 THEN '+' || regexp_replace(coalesce(default_ddi,'55'), '\D', '', 'g') || d
    ELSE '+' || d END
  FROM (SELECT coalesce(regexp_replace(p, '\D', '', 'g'), '') AS d) x
$$;

-- Recebe uma captura (spy, agente da Biblioteca ou script) e grava tudo numa transação.
-- Acha a oferta existente por: spy_offer_id > número do WhatsApp > alguma página já conhecida > nome + texto do anúncio.
-- Oferta nova entra como 'pendente' (fila de aprovação). Campos vazios nunca apagam o que já existe.
CREATE FUNCTION public.ingest_spy_capture(payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o jsonb := coalesce(payload->'oferta', '{}'::jsonb);
  target uuid := nullif(o->>'spy_offer_id', '')::uuid;
  phone text := public.normalize_phone(o->>'whatsapp_phone', CASE upper(coalesce(o->>'pais','')) WHEN 'MX' THEN '52' WHEN 'MÉXICO' THEN '52' WHEN 'MEXICO' THEN '52' WHEN 'ES' THEN '34' WHEN 'PT' THEN '351' ELSE '55' END);
  created boolean := false;
  matched_by text := 'id';
  p jsonb; a jsonb; s jsonb;
  n_pages int := 0; n_ads int := 0; n_steps int := 0;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy')) THEN
    RAISE EXCEPTION 'Sem permissão para registrar ofertas do SPY';
  END IF;

  IF target IS NULL AND phone <> '' THEN
    SELECT id INTO target FROM spy_offers WHERE whatsapp_phone = phone ORDER BY created_at LIMIT 1;
    matched_by := 'whatsapp';
  END IF;
  IF target IS NULL AND jsonb_typeof(payload->'paginas') = 'array' THEN
    SELECT sp.spy_offer_id INTO target FROM spy_offer_pages sp
      WHERE sp.page_id IN (SELECT x->>'page_id' FROM jsonb_array_elements(payload->'paginas') x)
      ORDER BY sp.first_seen_at LIMIT 1;
    matched_by := 'pagina';
  END IF;
  IF target IS NULL AND coalesce(o->>'page_name','') <> '' AND coalesce(o->>'ad_text','') <> '' THEN
    SELECT id INTO target FROM spy_offers
      WHERE lower(page_name) = lower(o->>'page_name') AND ad_text = o->>'ad_text' LIMIT 1;
    matched_by := 'nome_e_texto';
  END IF;

  IF target IS NULL THEN
    INSERT INTO spy_offers (name, product, niche, country, language, library_url, whatsapp_url, notes,
                            source, review_status, page_name, ad_text, whatsapp_phone, whatsapp_prefill, search_term, ai_tags)
    VALUES (
      coalesce(nullif(o->>'nome',''), nullif(o->>'page_name',''), 'Oferta SPY'),
      coalesce(o->>'produto',''), coalesce(o->>'nicho',''), coalesce(o->>'pais',''), coalesce(nullif(o->>'idioma',''),'Português'),
      coalesce(o->>'library_url',''),
      CASE WHEN phone <> '' THEN 'https://wa.me/' || substr(phone, 2) ELSE '' END,
      coalesce(o->>'notas',''),
      coalesce(nullif(o->>'source',''),'nativo'), 'pendente',
      coalesce(o->>'page_name',''), coalesce(o->>'ad_text',''), phone, coalesce(o->>'whatsapp_prefill',''),
      coalesce(o->>'search_term',''), coalesce(o->'ai_tags','{}'::jsonb))
    RETURNING id INTO target;
    created := true; matched_by := 'nova';
  ELSE
    UPDATE spy_offers SET
      page_name        = CASE WHEN page_name = '' THEN coalesce(o->>'page_name','') ELSE page_name END,
      ad_text          = CASE WHEN ad_text = '' THEN coalesce(o->>'ad_text','') ELSE ad_text END,
      whatsapp_phone   = CASE WHEN whatsapp_phone = '' THEN phone ELSE whatsapp_phone END,
      whatsapp_url     = CASE WHEN whatsapp_url = '' AND phone <> '' THEN 'https://wa.me/' || substr(phone, 2) ELSE whatsapp_url END,
      whatsapp_prefill = CASE WHEN whatsapp_prefill = '' THEN coalesce(o->>'whatsapp_prefill','') ELSE whatsapp_prefill END,
      library_url      = CASE WHEN library_url = '' THEN coalesce(o->>'library_url','') ELSE library_url END,
      ai_tags          = ai_tags || coalesce(o->'ai_tags','{}'::jsonb)
    WHERE id = target;
    IF NOT FOUND THEN RAISE EXCEPTION 'Oferta do SPY não encontrada'; END IF;
  END IF;

  FOR p IN SELECT * FROM jsonb_array_elements(coalesce(payload->'paginas','[]'::jsonb)) LOOP
    INSERT INTO spy_offer_pages (spy_offer_id, page_id, page_name, library_url, active_ads, currency)
    VALUES (target, p->>'page_id', coalesce(p->>'page_name',''), coalesce(p->>'library_url',''),
            nullif(p->>'active_ads','')::int, coalesce(p->>'currency',''))
    ON CONFLICT (spy_offer_id, page_id) DO UPDATE SET
      page_name   = CASE WHEN EXCLUDED.page_name <> '' THEN EXCLUDED.page_name ELSE spy_offer_pages.page_name END,
      library_url = CASE WHEN EXCLUDED.library_url <> '' THEN EXCLUDED.library_url ELSE spy_offer_pages.library_url END,
      active_ads  = coalesce(EXCLUDED.active_ads, spy_offer_pages.active_ads),
      currency    = CASE WHEN EXCLUDED.currency <> '' THEN EXCLUDED.currency ELSE spy_offer_pages.currency END,
      updated_at  = now();
    n_pages := n_pages + 1;
  END LOOP;

  FOR a IN SELECT * FROM jsonb_array_elements(coalesce(payload->'anuncios','[]'::jsonb)) LOOP
    INSERT INTO spy_library_ads (spy_offer_id, page_id, library_ad_id, title, snapshot_url, started_on, active, reach, demographics, file_id)
    VALUES (target, coalesce(a->>'page_id',''), a->>'library_ad_id', coalesce(a->>'title',''), coalesce(a->>'snapshot_url',''),
            nullif(a->>'started_on','')::date, coalesce((a->>'active')::boolean, true), nullif(a->>'reach','')::bigint,
            coalesce(a->'demographics','{}'::jsonb), nullif(a->>'file_id','')::uuid)
    ON CONFLICT (library_ad_id) DO UPDATE SET
      title        = CASE WHEN EXCLUDED.title <> '' THEN EXCLUDED.title ELSE spy_library_ads.title END,
      snapshot_url = CASE WHEN EXCLUDED.snapshot_url <> '' THEN EXCLUDED.snapshot_url ELSE spy_library_ads.snapshot_url END,
      started_on   = coalesce(EXCLUDED.started_on, spy_library_ads.started_on),
      active       = EXCLUDED.active,
      reach        = coalesce(EXCLUDED.reach, spy_library_ads.reach),
      demographics = CASE WHEN EXCLUDED.demographics <> '{}'::jsonb THEN EXCLUDED.demographics ELSE spy_library_ads.demographics END,
      file_id      = coalesce(EXCLUDED.file_id, spy_library_ads.file_id),
      updated_at   = now()
    WHERE spy_library_ads.spy_offer_id = target;  -- anúncio de outra oferta não é roubado
    IF FOUND THEN n_ads := n_ads + 1; END IF;
  END LOOP;

  -- Fluxo do WhatsApp: quando enviado, substitui o fluxo inteiro (é sempre a captura completa da conversa).
  IF jsonb_typeof(payload->'fluxo') = 'array' AND jsonb_array_length(payload->'fluxo') > 0 THEN
    DELETE FROM spy_flow_steps WHERE spy_offer_id = target;
    FOR s IN SELECT * FROM jsonb_array_elements(payload->'fluxo') LOOP
      INSERT INTO spy_flow_steps (spy_offer_id, position, sender, kind, content, transcript, file_id, delay_seconds, trigger, notes)
      VALUES (target, (s->>'position')::int, s->>'sender', s->>'kind', coalesce(s->>'content',''), coalesce(s->>'transcript',''),
              nullif(s->>'file_id','')::uuid, coalesce((s->>'delay_seconds')::int, 0), coalesce(nullif(s->>'trigger',''),'sequencia'),
              coalesce(s->>'notes',''));
      n_steps := n_steps + 1;
    END LOOP;
  END IF;

  -- Foto do dia (recalculada a cada captura).
  INSERT INTO spy_offer_daily (spy_offer_id, day, active_ads, pages, reach)
  SELECT target, current_date,
         coalesce((SELECT sum(active_ads) FROM spy_offer_pages WHERE spy_offer_id = target), 0),
         (SELECT count(*) FROM spy_offer_pages WHERE spy_offer_id = target),
         (SELECT sum(reach) FROM spy_library_ads WHERE spy_offer_id = target AND active)
  ON CONFLICT (spy_offer_id, day) DO UPDATE SET active_ads = EXCLUDED.active_ads, pages = EXCLUDED.pages, reach = EXCLUDED.reach;

  RETURN jsonb_build_object('spy_offer_id', target, 'criada', created, 'encontrada_por', matched_by,
                            'paginas', n_pages, 'anuncios', n_ads, 'etapas_fluxo', n_steps);
END $$;
REVOKE ALL ON FUNCTION public.ingest_spy_capture(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ingest_spy_capture(jsonb) TO authenticated;
